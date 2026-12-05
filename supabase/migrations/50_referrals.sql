-- 50_referrals.sql
--
-- NOT APPLIED YET (written 5 Dec 2026). Run it in the Supabase SQL editor, AFTER
-- setting REFERRAL_HASH_SECRET on the server. Until it is applied the referral
-- code finds no tables, logs one line per attempt, and does nothing else.
--
-- Referral program: every student has a link and earns 2 days of Pro per new
-- confirmed signup; campus ambassadors earn 3 days and have a higher monthly cap.
-- pro_until can never be pushed more than 180 days ahead.
--
-- Design rule: THIS FILE IS THE FINAL AUTHORITY. The app computes nothing that
-- affects Pro days. Every award goes through referral_record(), one transaction
-- holding a row lock on the referrer, and constraints make the abuse cases
-- impossible even if the app code has a bug:
--   * one reward per referred account        UNIQUE (referred_id)
--   * one reward per person, even after the account is deleted
--                                            UNIQUE (referred_email_hash)
--   * no loops: the referred account must be NEWER than the referrer (checked
--     below), so every referral points from an older to a newer account and a
--     cycle cannot exist
--   * no self-referral                       CHECK (referrer_id <> referred_id)
--   * monthly cap (Dhaka calendar month) and the 180-day ceiling, inside the lock
--   * velocity holds: too many from one referrer or one network in 24 h wait
--     for an admin
-- All tables have RLS on and NO policies; only the service role (server code)
-- can touch them. Emails, IPs and user agents are stored only as keyed hashes.
--
-- Additive only. Undo steps are at the end.

begin;

-- 1. Who has a link, and which tier ---------------------------------------------
create table if not exists public.referral_profiles (
  user_id           uuid primary key references auth.users (id) on delete cascade,
  code              text not null unique check (code ~ '^[2-9A-HJ-NP-Z]{8}$'),
  tier              text not null default 'member' check (tier in ('member', 'ambassador')),
  status            text not null default 'active' check (status in ('active', 'suspended')),
  ambassador_since  timestamptz,
  -- The ambassador agreed to a mention on GradeMax's social pages.
  social_mention_ok boolean not null default false,
  created_at        timestamptz not null default now(),
  check (tier <> 'ambassador' or ambassador_since is not null)
);

-- 2. One row per referred account -----------------------------------------------
-- Rows are kept when an account is deleted (the ids become NULL) so the email
-- hash keeps blocking a second reward for the same person.
create table if not exists public.referrals (
  id                  uuid primary key default gen_random_uuid(),
  referrer_id         uuid references auth.users (id) on delete set null,
  referred_id         uuid unique references auth.users (id) on delete set null,
  code                text not null,
  referred_email_hash text not null unique,
  -- held = waiting for an admin; capped = a real signup over a cap (no days);
  -- rejected = refused; voided = reversed by an admin (days taken back).
  status              text not null check (status in ('rewarded', 'held', 'capped', 'rejected', 'voided')),
  reason              text,
  tier_at_signup      text not null default 'member',
  days_awarded        integer not null default 0 check (days_awarded >= 0),
  ip_hash             text,
  ua_hash             text,
  -- Only filled for non-mainstream mail domains (a catch-all domain is the cheap
  -- way to farm signups); gmail, outlook, yahoo and similar are left NULL.
  email_domain        text,
  created_at          timestamptz not null default now(),
  decided_at          timestamptz,
  check (referrer_id is null or referred_id is null or referrer_id <> referred_id)
);

create index if not exists referrals_referrer_idx on public.referrals (referrer_id, status, decided_at);
create index if not exists referrals_referrer_created_idx on public.referrals (referrer_id, created_at);
create index if not exists referrals_ip_idx on public.referrals (ip_hash, created_at) where ip_hash is not null;
create index if not exists referrals_domain_idx on public.referrals (referrer_id, email_domain, created_at) where email_domain is not null;
create index if not exists referrals_status_idx on public.referrals (status, created_at);

-- 3. Ambassador applications (any student may apply; an admin decides) ------------
create table if not exists public.ambassador_applications (
  id             uuid primary key default gen_random_uuid(),
  user_id        uuid not null references auth.users (id) on delete cascade,
  -- Ambassadors must come from a school or a coaching centre (the name goes on the certificate).
  institution_type text not null check (institution_type in ('school', 'coaching')),
  school         text not null check (char_length(btrim(school)) between 2 and 120),
  year_level     text check (year_level is null or char_length(year_level) <= 60),
  reason         text not null check (char_length(btrim(reason)) between 20 and 1000),
  social_consent boolean not null default false,
  -- Ambassadors must join the GradeMax Discord; an admin checks this name is in the server before approving.
  discord_username text check (discord_username is null or discord_username ~ '^[a-z0-9_.]{2,32}(#[0-9]{4})?$'),
  status         text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  admin_note     text,
  reviewed_by    uuid references auth.users (id) on delete set null,
  reviewed_at    timestamptz,
  created_at     timestamptz not null default now()
);

-- At most one open application per student.
create unique index if not exists ambassador_applications_one_pending
  on public.ambassador_applications (user_id) where status = 'pending';

alter table public.referral_profiles       enable row level security;
alter table public.referrals               enable row level security;
alter table public.ambassador_applications enable row level security;
revoke all on public.referral_profiles, public.referrals, public.ambassador_applications from anon, authenticated;

-- 4. The rules, in one place ------------------------------------------------------
-- Per tier: days per signup, signups paid per Dhaka calendar month, and how many
-- new referrals in 24 h a referrer may bring before the rest wait for an admin
-- (an ambassador announcing in class can legitimately bring a dozen at once).
-- MUST match REFERRAL_DAYS, MONTHLY_CAP and VELOCITY_PER_REFERRER in
-- src/lib/referrals/constants.ts (tests/referrals.test.ts fails if they differ).
create or replace function public.referral_tier_rules(p_tier text)
returns table (days integer, month_cap integer, velocity integer)
language sql
immutable
as $$
  select t.days, t.month_cap, t.velocity
  from (values
    ('member',     2, 10, 5),
    ('ambassador', 3, 30, 15)
  ) as t(tier, days, month_cap, velocity)
  where t.tier = p_tier;
$$;

-- 5. Pay one held referral. The caller must already hold the referrer's profile
-- row lock. Applies the monthly cap and the 180-day ceiling.
create or replace function public._referral_award(p_referral uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_ceiling_days constant int := 180;
  r             public.referrals%rowtype;
  v_tier        text;
  v_days        int;
  v_cap         int;
  v_month_start timestamptz;
  v_paid        int;
  v_pro         timestamptz;
  v_base        timestamptz;
  v_ceiling     timestamptz;
  v_grant       int;
begin
  select * into r from public.referrals where id = p_referral for update;
  if not found or r.status <> 'held' or r.referrer_id is null then
    return;
  end if;

  select tier into v_tier from public.referral_profiles where user_id = r.referrer_id;
  v_tier := coalesce(v_tier, 'member');
  select t.days, t.month_cap into v_days, v_cap from public.referral_tier_rules(v_tier) t;

  v_month_start := date_trunc('month', now() at time zone 'Asia/Dhaka') at time zone 'Asia/Dhaka';
  select count(*) into v_paid
  from public.referrals
  where referrer_id = r.referrer_id and status = 'rewarded' and decided_at >= v_month_start;

  if v_paid >= v_cap then
    update public.referrals
       set status = 'capped', reason = 'monthly_cap', tier_at_signup = v_tier, decided_at = now()
     where id = p_referral;
    return;
  end if;

  select pro_until into v_pro from public.profiles where id = r.referrer_id;
  v_base := greatest(coalesce(v_pro, now()), now());
  v_ceiling := now() + make_interval(days => v_ceiling_days);
  v_grant := least(v_days, floor(extract(epoch from (v_ceiling - v_base)) / 86400)::int);

  if v_grant <= 0 then
    update public.referrals
       set status = 'capped', reason = 'ceiling', tier_at_signup = v_tier, decided_at = now()
     where id = p_referral;
    return;
  end if;

  update public.profiles set pro_until = v_base + make_interval(days => v_grant) where id = r.referrer_id;
  update public.referrals
     set status = 'rewarded', reason = null, days_awarded = v_grant, tier_at_signup = v_tier, decided_at = now()
   where id = p_referral;
end;
$$;

-- 6. Record a referral and pay it, atomically ---------------------------------
-- p_precheck is a rejection the app already decided (alias of the referrer,
-- disposable address ...). Everything else is decided here.
create or replace function public.referral_record(
  p_referrer          uuid,
  p_referred          uuid,
  p_code              text,
  p_email_hash        text,
  p_ip_hash           text,
  p_ua_hash           text,
  p_precheck          text,
  p_email_domain      text,
  p_ip_velocity       int
)
returns table (referral_id uuid, status text, days_awarded int, reason text)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_existing         public.referrals%rowtype;
  v_profile          public.referral_profiles%rowtype;
  v_role             text;
  v_referrer_created timestamptz;
  v_referred_created timestamptz;
  v_referred_confirmed timestamptz;
  v_velocity         int;
  v_verdict          text := 'held';  -- 'held' means "go on to pay it"
  v_reason           text := null;
  v_id               uuid;
begin
  -- Your own account can never be your referral. (The table forbids such a row,
  -- so answer here instead of failing.)
  if p_referrer = p_referred then
    return query select null::uuid, 'rejected'::text, 0, 'self_referral'::text;
    return;
  end if;

  -- Idempotent: a second call for the same account or the same person returns
  -- the first answer and changes nothing. Checked BEFORE taking the lock, so a
  -- replayed sign-in never queues behind (or blocks) a popular referrer's row.
  select * into v_existing from public.referrals
   where referred_id = p_referred or referred_email_hash = p_email_hash
   limit 1;
  if found then
    return query select v_existing.id, v_existing.status, v_existing.days_awarded, v_existing.reason;
    return;
  end if;

  -- A referral link only counts at sign-up. An existing account signing in
  -- through someone's link (or writing a code into its own metadata later) is
  -- refused here, read from auth.users, never trusted from the app. No row is
  -- written: the person stays free to be nobody's referral.
  select u.created_at, u.email_confirmed_at into v_referred_created, v_referred_confirmed
    from auth.users u where u.id = p_referred;
  if v_referred_created is null or v_referred_confirmed is null
     or v_referred_created < timestamptz '2026-12-05T00:00:00Z'
     or v_referred_created < now() - interval '7 days'
     or v_referred_confirmed < now() - interval '60 minutes'
     or v_referred_confirmed > now() + interval '1 minute' then
    return query select null::uuid, 'rejected'::text, 0, 'not_new_signup'::text;
    return;
  end if;

  -- One referrer at a time: caps, velocity counts and the ceiling are all read
  -- and written under this lock. NO KEY UPDATE does not block inserts that merely
  -- reference the row (foreign keys).
  perform 1 from public.profiles where id = p_referrer for no key update;
  if not found then
    return query select null::uuid, 'rejected'::text, 0, 'referrer_missing'::text;
    return;
  end if;

  -- Re-check under the lock: another transaction may have just recorded this person.
  select * into v_existing from public.referrals
   where referred_id = p_referred or referred_email_hash = p_email_hash
   limit 1;
  if found then
    return query select v_existing.id, v_existing.status, v_existing.days_awarded, v_existing.reason;
    return;
  end if;

  select * into v_profile from public.referral_profiles where user_id = p_referrer;
  select role into v_role from public.profiles where id = p_referrer;
  select created_at into v_referrer_created from auth.users where id = p_referrer;
  select t.velocity into v_velocity from public.referral_tier_rules(coalesce(v_profile.tier, 'member')) t;

  if p_precheck is not null then
    v_verdict := 'rejected'; v_reason := p_precheck;
  elsif v_profile.user_id is null or v_profile.code <> p_code then
    v_verdict := 'rejected'; v_reason := 'invalid_code';
  elsif v_profile.status <> 'active' then
    v_verdict := 'rejected'; v_reason := 'referrer_suspended';
  elsif coalesce(v_role, 'student') <> 'student' then
    v_verdict := 'rejected'; v_reason := 'referrer_not_student';
  elsif v_referrer_created is null or v_referred_created is null or v_referrer_created >= v_referred_created then
    -- This is what makes a referral loop impossible.
    v_verdict := 'rejected'; v_reason := 'referrer_not_older';
  -- Rejected rows are not counted below: otherwise anyone could push a referrer
  -- over the limit by sending junk signups through their link.
  elsif v_velocity > 0 and (
          select count(*) from public.referrals rf
           where rf.referrer_id = p_referrer and rf.created_at > now() - interval '24 hours'
             and rf.status in ('rewarded', 'held', 'capped')
        ) >= v_velocity then
    v_verdict := 'review'; v_reason := 'velocity_referrer';
  elsif p_ip_hash is not null and p_ip_velocity > 0 and (
          select count(*) from public.referrals rf
           where rf.ip_hash = p_ip_hash and rf.created_at > now() - interval '24 hours'
             and rf.status in ('rewarded', 'held', 'capped')
        ) >= p_ip_velocity then
    v_verdict := 'review'; v_reason := 'velocity_network';
  elsif p_email_domain is not null and (
          select count(*) from public.referrals rf
           where rf.referrer_id = p_referrer and rf.email_domain = p_email_domain
             and rf.created_at > now() - interval '24 hours'
             and rf.status in ('rewarded', 'held', 'capped')
        ) >= 2 then
    -- Three signups from one uncommon domain in a day look like a catch-all
    -- mailbox, not three classmates on different providers.
    v_verdict := 'review'; v_reason := 'velocity_domain';
  end if;

  insert into public.referrals
    (referrer_id, referred_id, code, referred_email_hash, status, reason, tier_at_signup, ip_hash, ua_hash, email_domain, decided_at)
  values
    (p_referrer, p_referred, p_code, p_email_hash,
     case when v_verdict = 'review' then 'held' when v_verdict = 'held' then 'held' else v_verdict end,
     v_reason, coalesce(v_profile.tier, 'member'), p_ip_hash, p_ua_hash, p_email_domain,
     case when v_verdict = 'rejected' then now() else null end)
  on conflict do nothing
  returning id into v_id;

  if v_id is null then
    -- Lost a race with another referrer's transaction for the same person.
    select * into v_existing from public.referrals
     where referred_id = p_referred or referred_email_hash = p_email_hash
     limit 1;
    return query select v_existing.id, v_existing.status, v_existing.days_awarded, v_existing.reason;
    return;
  end if;

  if v_verdict = 'held' then
    perform public._referral_award(v_id);
  end if;

  return query
    select r.id, r.status, r.days_awarded, r.reason from public.referrals r where r.id = v_id;
end;
$$;

-- 7. Admin actions ------------------------------------------------------------------
-- Pay a held referral (after review). Re-checks the referrer and both caps.
create or replace function public.referral_release(p_referral uuid)
returns table (status text, days_awarded int, reason text)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  r public.referrals%rowtype;
  v_profile_status text;
begin
  select * into r from public.referrals where id = p_referral;
  if not found then raise exception 'referral not found'; end if;
  if r.referrer_id is not null then
    perform 1 from public.profiles where id = r.referrer_id for no key update;
  end if;
  select * into r from public.referrals where id = p_referral for update;

  if r.status = 'held' then
    select rp.status into v_profile_status from public.referral_profiles rp where rp.user_id = r.referrer_id;
    if r.referrer_id is null or r.referred_id is null or v_profile_status is distinct from 'active' then
      update public.referrals set status = 'rejected', reason = 'not_releasable', decided_at = now() where id = p_referral;
    else
      perform public._referral_award(p_referral);
    end if;
  end if;

  return query select x.status, x.days_awarded, x.reason from public.referrals x where x.id = p_referral;
end;
$$;

create or replace function public.referral_reject(p_referral uuid, p_reason text)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  update public.referrals
     set status = 'rejected', reason = left(coalesce(nullif(btrim(p_reason), ''), 'admin_rejected'), 120), decided_at = now()
   where id = p_referral and status = 'held';
  return found;
end;
$$;

-- Reverse a referral: a rewarded one gives its days back (never below "now").
create or replace function public.referral_void(p_referral uuid, p_reason text)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  r public.referrals%rowtype;
begin
  select * into r from public.referrals where id = p_referral;
  if not found then return false; end if;
  if r.referrer_id is not null then
    perform 1 from public.profiles where id = r.referrer_id for no key update;
  end if;
  select * into r from public.referrals where id = p_referral for update;
  -- A refusal ('rejected') or an already reversed referral stays as it is.
  if r.status not in ('rewarded', 'held', 'capped') then return false; end if;

  if r.status = 'rewarded' and r.referrer_id is not null and r.days_awarded > 0 then
    update public.profiles
       set pro_until = greatest(now(), pro_until - make_interval(days => r.days_awarded))
     where id = r.referrer_id and pro_until > now();
  end if;

  update public.referrals
     set status = 'voided', reason = left(coalesce(nullif(btrim(p_reason), ''), 'admin_voided'), 120), decided_at = now()
   where id = p_referral;
  return true;
end;
$$;

-- Approve an ambassador application: the student becomes an ambassador at once.
create or replace function public.ambassador_approve(p_application uuid, p_admin uuid)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  a public.ambassador_applications%rowtype;
begin
  select * into a from public.ambassador_applications where id = p_application for update;
  if not found or a.status <> 'pending' then return false; end if;
  -- Teachers and admins cannot be ambassadors (they could not earn anyway).
  if coalesce((select role from public.profiles where id = a.user_id), 'student') <> 'student' then
    return false;
  end if;

  update public.referral_profiles
     set tier = 'ambassador',
         ambassador_since = coalesce(ambassador_since, now()),
         social_mention_ok = a.social_consent
   where user_id = a.user_id;
  if not found then raise exception 'applicant has no referral profile'; end if;

  update public.ambassador_applications
     set status = 'approved', reviewed_by = p_admin, reviewed_at = now()
   where id = p_application;
  return true;
end;
$$;

-- 8. Nobody but the server may call these --------------------------------------------
revoke all on function public.referral_tier_rules(text)               from public, anon, authenticated;
revoke all on function public._referral_award(uuid)                   from public, anon, authenticated;
revoke all on function public.referral_record(uuid, uuid, text, text, text, text, text, text, int)
                                                                      from public, anon, authenticated;
revoke all on function public.referral_release(uuid)                  from public, anon, authenticated;
revoke all on function public.referral_reject(uuid, text)             from public, anon, authenticated;
revoke all on function public.referral_void(uuid, text)               from public, anon, authenticated;
revoke all on function public.ambassador_approve(uuid, uuid)          from public, anon, authenticated;

grant execute on function public.referral_tier_rules(text)            to service_role;
grant execute on function public._referral_award(uuid)                to service_role;
grant execute on function public.referral_record(uuid, uuid, text, text, text, text, text, text, int)
                                                                      to service_role;
grant execute on function public.referral_release(uuid)               to service_role;
grant execute on function public.referral_reject(uuid, text)          to service_role;
grant execute on function public.referral_void(uuid, text)            to service_role;
grant execute on function public.ambassador_approve(uuid, uuid)       to service_role;

commit;

-- Undo:
--   drop function if exists public.ambassador_approve(uuid, uuid);
--   drop function if exists public.referral_void(uuid, text);
--   drop function if exists public.referral_reject(uuid, text);
--   drop function if exists public.referral_release(uuid);
--   drop function if exists public.referral_record(uuid, uuid, text, text, text, text, text, text, int);
--   drop function if exists public._referral_award(uuid);
--   drop function if exists public.referral_tier_rules(text);
--   drop table if exists public.ambassador_applications, public.referrals, public.referral_profiles;
