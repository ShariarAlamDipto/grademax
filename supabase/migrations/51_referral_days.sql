-- 51_referral_days.sql (9 Dec 2026)
-- Referral rewards raised (user decision): members earn 3 days of Pro per new
-- confirmed signup (was 2) and campus ambassadors earn 5 (was 3). Monthly caps
-- and the 24-hour velocity limits are unchanged.
--
-- Only the rules function changes. Referrals already paid keep the days they
-- were paid (days_awarded is stored on each row); every payment from now on uses
-- the new numbers, because _referral_award and referral_record read this
-- function each time.
--
-- MUST match REFERRAL_DAYS, MONTHLY_CAP and VELOCITY_PER_REFERRER in
-- src/lib/referrals/constants.ts (tests/referrals.test.ts fails if they differ).

create or replace function public.referral_tier_rules(p_tier text)
returns table (days integer, month_cap integer, velocity integer)
language sql
immutable
as $$
  select t.days, t.month_cap, t.velocity
  from (values
    ('member',     3, 10, 5),
    ('ambassador', 5, 30, 15)
  ) as t(tier, days, month_cap, velocity)
  where t.tier = p_tier;
$$;

-- Same privileges as migration 50 (create or replace keeps them; restated so the
-- file is safe to run on its own).
revoke all on function public.referral_tier_rules(text) from public, anon, authenticated;
grant execute on function public.referral_tier_rules(text) to service_role;

-- Rollback: rerun this file with ('member', 2, 10, 5) and ('ambassador', 3, 30, 15).
