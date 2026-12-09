-- 52: both people get Pro, and a code can be entered after sign-up (9 Dec 2026).
--
-- 1. Two-sided reward. A friend who joins through a referral gets
--    referral_friend_days() (3) extra days of Pro on top of the welcome pack,
--    paid when the referral is real (rewarded, or capped only because the
--    REFERRER hit a limit). Held referrals pay the friend when an admin
--    releases them. A void takes the friend's days back too. The same 180-day
--    ceiling applies to the friend.
-- 2. Late claim. referral_record gains p_late_claim (default false). With it,
--    a brand-new account (created on or after 5 Dec 2026, at most 7 days old,
--    email confirmed) may still be referred after the 60-minute sign-up
--    window: the student typed a friend's code on /referrals, or their
--    sign-in could not be attributed at the time (a code kept server-side).
--    Everything else (one referral per person, referrer older than the
--    friend, caps, velocity, review holds) is unchanged. A refused late claim
--    writes no row, so a wrong code does not use up the student's claim.
--
-- Rollback:
--   drop function public._referral_award(uuid);
--   alter function public._referral_award_core(uuid) rename to _referral_award;
--   drop function public._referral_friend_bonus(uuid);
--   drop function public.referral_friend_days();
--   drop function public.referral_record(uuid, uuid, text, text, text, text, text, text, int, boolean);
--   then re-run sections 6, 7 (referral_void) and 8 (grants) of 50_referrals.sql;
--   alter table public.referrals drop column friend_days_awarded;

alter table public.referrals
  add column if not exists friend_days_awarded integer not null default 0 check (friend_days_awarded >= 0);

create or replace function public.referral_friend_days()
returns integer
language sql
immutable
as $$ select 3 $$;

-- Pays the referred friend once. Called with the referral row already locked.
create or replace function public._referral_friend_bonus(p_referral uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_ceiling_days constant int := 180;
  r       public.referrals%rowtype;
  v_pro   timestamptz;
  v_base  timestamptz;
  v_grant int;
begin
  select * into r from public.referrals where id = p_referral for update;
  if not found or r.referred_id is null or r.friend_days_awarded > 0 then return; end if;
  -- A capped referral is still a real friend: only the referrer was over a limit.
  if r.status not in ('rewarded', 'capped') then return; end if;
  if r.status = 'capped' and r.reason not in ('monthly_cap', 'ceiling') then return; end if;

  select pro_until into v_pro from public.profiles where id = r.referred_id for no key update;
  if not found then return; end if;
  v_base  := greatest(coalesce(v_pro, now()), now());
  v_grant := least(public.referral_friend_days(),
                   floor(extract(epoch from (now() + make_interval(days => v_ceiling_days) - v_base)) / 86400)::int);
  if v_grant <= 0 then return; end if;

  update public.profiles set pro_until = v_base + make_interval(days => v_grant) where id = r.referred_id;
  update public.referrals set friend_days_awarded = v_grant where id = p_referral;
end;
$$;

-- The referrer's payment (migration 50) keeps its body; the friend is paid right after it.
alter function public._referral_award(uuid) rename to _referral_award_core;

create or replace function public._referral_award(p_referral uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  perform public._referral_award_core(p_referral);
  perform public._referral_friend_bonus(p_referral);
end;
$$;

-- Record a referral (migration 50 body; changes are marked "52:").
drop function if exists public.referral_record(uuid, uuid, text, text, text, text, text, text, int);

create or replace function public.referral_record(
  p_referrer          uuid,
  p_referred          uuid,
  p_code              text,
  p_email_hash        text,
  p_ip_hash           text,
  p_ua_hash           text,
  p_precheck          text,
  p_email_domain      text,
  p_ip_velocity       int,
  p_late_claim        boolean default false
)
returns table (referral_id uuid, status text, days_awarded int, reason text, friend_days_awarded int)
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
  if p_referrer = p_referred then
    return query select null::uuid, 'rejected'::text, 0, 'self_referral'::text, 0;
    return;
  end if;

  select * into v_existing from public.referrals
   where referred_id = p_referred or referred_email_hash = p_email_hash
   limit 1;
  if found then
    return query select v_existing.id, v_existing.status, v_existing.days_awarded, v_existing.reason, v_existing.friend_days_awarded;
    return;
  end if;

  -- Only brand-new accounts. 52: a late claim skips the 60-minute sign-up
  -- window but keeps every other limit (launch date, 7 days, confirmed).
  select u.created_at, u.email_confirmed_at into v_referred_created, v_referred_confirmed
    from auth.users u where u.id = p_referred;
  if v_referred_created is null or v_referred_confirmed is null
     or v_referred_created < timestamptz '2026-12-05T00:00:00Z'
     or v_referred_created < now() - interval '7 days'
     or (not coalesce(p_late_claim, false) and v_referred_confirmed < now() - interval '60 minutes')
     or v_referred_confirmed > now() + interval '1 minute' then
    return query select null::uuid, 'rejected'::text, 0, 'not_new_signup'::text, 0;
    return;
  end if;

  perform 1 from public.profiles where id = p_referrer for no key update;
  if not found then
    return query select null::uuid, 'rejected'::text, 0, 'referrer_missing'::text, 0;
    return;
  end if;

  select * into v_existing from public.referrals
   where referred_id = p_referred or referred_email_hash = p_email_hash
   limit 1;
  if found then
    return query select v_existing.id, v_existing.status, v_existing.days_awarded, v_existing.reason, v_existing.friend_days_awarded;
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
    v_verdict := 'rejected'; v_reason := 'referrer_not_older';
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
    v_verdict := 'review'; v_reason := 'velocity_domain';
  end if;

  -- 52: a refused late claim (a wrong or unusable code typed by the student)
  -- writes no row, so the student can still try their real friend's code.
  if coalesce(p_late_claim, false) and v_verdict = 'rejected' then
    return query select null::uuid, 'rejected'::text, 0, v_reason, 0;
    return;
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
    select * into v_existing from public.referrals
     where referred_id = p_referred or referred_email_hash = p_email_hash
     limit 1;
    return query select v_existing.id, v_existing.status, v_existing.days_awarded, v_existing.reason, v_existing.friend_days_awarded;
    return;
  end if;

  if v_verdict = 'held' then
    perform public._referral_award(v_id);
  end if;

  return query
    select r.id, r.status, r.days_awarded, r.reason, r.friend_days_awarded from public.referrals r where r.id = v_id;
end;
$$;

-- Void (migration 50 body) now also takes back the friend's bonus.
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
  if r.status not in ('rewarded', 'held', 'capped') then return false; end if;

  if r.status = 'rewarded' and r.referrer_id is not null and r.days_awarded > 0 then
    update public.profiles
       set pro_until = greatest(now(), pro_until - make_interval(days => r.days_awarded))
     where id = r.referrer_id and pro_until > now();
  end if;
  -- 52: the friend's bonus goes too.
  if r.referred_id is not null and r.friend_days_awarded > 0 then
    update public.profiles
       set pro_until = greatest(now(), pro_until - make_interval(days => r.friend_days_awarded))
     where id = r.referred_id and pro_until > now();
  end if;

  update public.referrals
     set status = 'voided', reason = left(coalesce(nullif(btrim(p_reason), ''), 'admin_voided'), 120), decided_at = now()
   where id = p_referral;
  return true;
end;
$$;

-- Privileges: the service role only (same as migration 50).
revoke all on function public.referral_friend_days()                  from public, anon, authenticated;
revoke all on function public._referral_friend_bonus(uuid)            from public, anon, authenticated;
revoke all on function public._referral_award(uuid)                   from public, anon, authenticated;
revoke all on function public._referral_award_core(uuid)              from public, anon, authenticated;
revoke all on function public.referral_record(uuid, uuid, text, text, text, text, text, text, int, boolean)
  from public, anon, authenticated;
revoke all on function public.referral_void(uuid, text)               from public, anon, authenticated;

grant execute on function public.referral_friend_days()               to service_role;
grant execute on function public._referral_friend_bonus(uuid)         to service_role;
grant execute on function public._referral_award(uuid)                to service_role;
grant execute on function public._referral_award_core(uuid)           to service_role;
grant execute on function public.referral_record(uuid, uuid, text, text, text, text, text, text, int, boolean)
  to service_role;
grant execute on function public.referral_void(uuid, text)            to service_role;
