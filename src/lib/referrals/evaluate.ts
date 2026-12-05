import { NEW_ACCOUNT_WINDOW_DAYS, PROGRAM_START_ISO, SIGNUP_WINDOW_MINUTES } from "./constants"
import { isDisposableEmail, normalizeEmail } from "./email"

const DAY_MS = 24 * 60 * 60 * 1000

/** True only for an account created after launch and within the last few days. */
export function isNewAccountEligible(createdAtIso: string | null | undefined, now: number): boolean {
  if (!createdAtIso) return false
  const created = Date.parse(createdAtIso)
  if (Number.isNaN(created)) return false
  if (created < Date.parse(PROGRAM_START_ISO)) return false
  if (created > now + 60_000) return false // from the future: clock trouble or forgery
  return now - created <= NEW_ACCOUNT_WINDOW_DAYS * DAY_MS
}

/**
 * True only at sign-up: a new account (see isNewAccountEligible) whose email was
 * confirmed within SIGNUP_WINDOW_MINUTES. An existing account that signs in
 * through someone's referral link, or writes a code into its own metadata
 * later, is refused.
 */
export function isFreshSignup(
  createdAtIso: string | null | undefined,
  confirmedAtIso: string | null | undefined,
  now: number
): boolean {
  if (!isNewAccountEligible(createdAtIso, now) || !confirmedAtIso) return false
  const confirmed = Date.parse(confirmedAtIso)
  if (Number.isNaN(confirmed)) return false
  if (confirmed > now + 60_000) return false
  return now - confirmed <= SIGNUP_WINDOW_MINUTES * 60_000
}

export type StaticRejection = "self_referral" | "disposable_email" | "invalid_email"

export interface StaticCheckInput {
  referrerId: string
  referredId: string
  referrerEmail: string | null
  referredEmail: string
}

/** Rejections that need no database: the reason, or null when the referral may go on. */
export function staticRejection(input: StaticCheckInput): StaticRejection | null {
  if (input.referrerId === input.referredId) return "self_referral"
  const referred = normalizeEmail(input.referredEmail)
  if (!referred) return "invalid_email"
  const referrer = normalizeEmail(input.referrerEmail)
  if (referrer && referrer === referred) return "self_referral"
  if (isDisposableEmail(referred)) return "disposable_email"
  return null
}
