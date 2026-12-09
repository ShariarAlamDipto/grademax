// Referral program numbers. The SQL function in
// supabase/migrations/51_referral_days.sql (rules) and 50_referrals.sql carry the same values (it is the final
// authority); tests/referrals.test.ts fails if the two ever differ.

export type ReferralTier = "member" | "ambassador"

/** Days of Pro a referrer earns for one qualified signup. */
export const REFERRAL_DAYS: Record<ReferralTier, number> = { member: 3, ambassador: 5 }

/**
 * Extra days of Pro the referred friend gets on top of the welcome pack, so
 * both people gain (migration 52, referral_friend_days()).
 */
export const FRIEND_BONUS_DAYS = 3

/** Rewarded signups one referrer can be paid for in a calendar month (Dhaka time). */
export const MONTHLY_CAP: Record<ReferralTier, number> = { member: 10, ambassador: 30 }

/** pro_until can never be pushed further than this many days from now. */
export const MAX_DAYS_AHEAD = 180

/** An account older than this can no longer be referred. */
export const NEW_ACCOUNT_WINDOW_DAYS = 7

/**
 * A referral link only counts at sign-up: the account's email must have been
 * confirmed (for Google, the account created) within this many minutes of the
 * sign-in that records it. An existing account signing in through a link earns
 * nobody anything. The SQL function enforces the same window.
 */
export const SIGNUP_WINDOW_MINUTES = 60

/** Accounts created before this are never referral targets. */
export const PROGRAM_START_ISO = "2026-12-05T00:00:00Z"

/** New referrals one referrer may bring in 24 h before the rest are held for review. */
export const VELOCITY_PER_REFERRER: Record<ReferralTier, number> = { member: 5, ambassador: 15 }

/**
 * New referrals from one network (IP hash) in 24 h before the rest are held.
 * Loose on purpose: mobile carriers in Bangladesh share one address across many
 * phones, and a hold is only a delay for an admin, never a rejection.
 */
export const VELOCITY_PER_IP = 5

/** The query parameter that carries a code: /login?ref=CODE and /auth/callback?ref=CODE (Google). */
export const REF_PARAM = "ref"

/**
 * A code kept on the account (app_metadata, which only the server can write)
 * when its sign-up could not be attributed at the time. It is tried again on
 * the next sign-in, as a late claim.
 */
export const PENDING_REF_KEY = "referral_pending"

export const REF_COOKIE = "gm_ref"
export const REF_COOKIE_MAX_AGE_SECONDS = 30 * 24 * 60 * 60
