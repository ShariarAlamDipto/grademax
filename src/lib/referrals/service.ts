import { VELOCITY_PER_IP } from "./constants"
import { normalizeCode } from "./code"
import { normalizeEmail, uncommonDomain } from "./email"
import { isFreshSignup, isNewAccountEligible, staticRejection } from "./evaluate"
import type { Hasher } from "./hash"

// The attribution flow. It talks to storage only through ReferralStore, so the
// rules can be tested without a database. store.ts is the Supabase version.

export interface RecordParams {
  referrerId: string
  referredId: string
  code: string
  emailHash: string
  ipHash: string | null
  uaHash: string | null
  /** A rejection already decided in code, or null. The database still re-checks everything else. */
  precheck: string | null
  /** Set only for uncommon mail domains (catch-all farming check). */
  emailDomain: string | null
  ipVelocity: number
  /** Skip the 60-minute sign-up window (the database keeps the 7-day limit). */
  lateClaim: boolean
}

export interface RecordResult {
  status: string
  daysAwarded: number
  reason: string | null
  /** Bonus days the referred friend received. */
  friendDays: number
}

export interface ReferralStore {
  findReferrerByCode(code: string): Promise<{ userId: string; email: string | null } | null>
  record(params: RecordParams): Promise<RecordResult>
}

export interface AttributeInput {
  userId: string
  email: string | null | undefined
  emailConfirmedAt: string | null | undefined
  createdAt: string | null | undefined
  /** user_metadata.ref_code, written when the account was created. */
  metadataRef: string | null | undefined
  /** A code the student gave on purpose: ?ref on the Google callback, or typed on /referrals. */
  explicitRef?: string | null
  /** The gm_ref cookie. */
  cookieRef: string | null | undefined
  /**
   * A late claim: the account is new (7 days) but past the 60-minute sign-up
   * window. Only for a code the student typed, or one kept server-side when
   * the sign-up could not be attributed at the time.
   */
  lateClaim?: boolean
  ip: string
  userAgent: string | null | undefined
  now?: number
}

export type AttributeOutcome =
  | { outcome: "disabled" | "not_new" | "unconfirmed" | "no_code" | "unknown_code" | "error" }
  | { outcome: "recorded"; status: string; daysAwarded: number; reason: string | null; friendDays: number }

/**
 * The code to use, strongest first: the one written into the account at
 * sign-up, then one given on purpose, then the link cookie.
 */
export function chooseReferralCode(input: Pick<AttributeInput, "metadataRef" | "explicitRef" | "cookieRef">): string | null {
  return normalizeCode(input.metadataRef) ?? normalizeCode(input.explicitRef) ?? normalizeCode(input.cookieRef)
}

/**
 * Called after a sign-in. Never throws: a referral problem must not block a
 * student from signing in. Returning users exit before any database call.
 */
export async function attributeReferral(
  store: ReferralStore,
  hash: Hasher | null,
  input: AttributeInput
): Promise<AttributeOutcome> {
  if (!hash) return { outcome: "disabled" }
  const now = input.now ?? Date.now()
  if (!isNewAccountEligible(input.createdAt, now)) return { outcome: "not_new" }
  if (!input.emailConfirmedAt || !input.email) return { outcome: "unconfirmed" }
  // Existing accounts signing in through a referral link: nothing is counted.
  // A late claim still needs a new account (checked above), just not the 60-minute window.
  if (!input.lateClaim && !isFreshSignup(input.createdAt, input.emailConfirmedAt, now)) return { outcome: "not_new" }

  const code = chooseReferralCode(input)
  if (!code) return { outcome: "no_code" }

  try {
    const referrer = await store.findReferrerByCode(code)
    if (!referrer) return { outcome: "unknown_code" }

    const precheck = staticRejection({
      referrerId: referrer.userId,
      referredId: input.userId,
      referrerEmail: referrer.email,
      referredEmail: input.email,
    })
    const normalised = input.email.trim().toLowerCase()
    // Hash the normalised form so a +tag or a dotted Gmail copy maps to the same value.
    const emailHash = hash(foldForHash(normalised))
    const ip = input.ip && input.ip !== "unknown" ? input.ip : null

    const result = await store.record({
      referrerId: referrer.userId,
      referredId: input.userId,
      code,
      emailHash,
      ipHash: ip ? hash(`ip:${ip}`) : null,
      uaHash: input.userAgent ? hash(`ua:${input.userAgent}`) : null,
      precheck,
      emailDomain: uncommonDomain(normalised),
      ipVelocity: VELOCITY_PER_IP,
      lateClaim: !!input.lateClaim,
    })
    return { outcome: "recorded", status: result.status, daysAwarded: result.daysAwarded, reason: result.reason, friendDays: result.friendDays }
  } catch (err) {
    console.error("[referrals] attribution failed:", err instanceof Error ? err.message : err)
    return { outcome: "error" }
  }
}

function foldForHash(email: string): string {
  return normalizeEmail(email) ?? email
}
