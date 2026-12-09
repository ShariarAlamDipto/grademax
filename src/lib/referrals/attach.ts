import type { NextRequest, NextResponse } from "next/server"
import type { SupabaseClient, User } from "@supabase/supabase-js"
import { getClientIp } from "@/lib/store/rateLimit"
import { normalizeCode } from "./code"
import { PENDING_REF_KEY, REF_COOKIE, REF_PARAM } from "./constants"
import { isFreshSignup } from "./evaluate"
import { getReferralHasher } from "./hash"
import { attributeReferral, chooseReferralCode, type AttributeInput, type AttributeOutcome } from "./service"
import { supabaseReferralStore } from "./store"

let warnedNoSecret = false

// Sign-in must never wait on the referral program for long.
const ATTRIBUTION_TIMEOUT_MS = 4000

/** Outcomes after which the code has done its job (paid, refused or meaningless). */
const SETTLED = new Set<AttributeOutcome["outcome"]>(["recorded", "unknown_code", "not_new"])

/**
 * Runs the referral attribution for a just-signed-in user. Call it AFTER the
 * welcome pack has been granted. Never throws and never blocks sign-in.
 *
 * Codes, strongest first: the one written into the account at sign-up, the
 * ?ref the login page put on the Google callback, then the link cookie.
 * When a brand-new sign-up cannot be recorded right now (program switched off,
 * database slow), its code is kept on the account (app_metadata, server-only)
 * and tried again at the next sign-in as a late claim, so nobody loses a
 * referral to a passing fault.
 */
export async function runReferralAttribution(
  admin: SupabaseClient,
  request: NextRequest,
  response: NextResponse,
  user: User
): Promise<AttributeOutcome> {
  const hash = getReferralHasher()
  if (!hash && !warnedNoSecret) {
    warnedNoSecret = true
    console.error("[referrals] REFERRAL_HASH_SECRET is not set (16+ characters): referrals are switched off")
  }
  try {
    const meta = user.user_metadata as Record<string, unknown> | undefined
    const pending = normalizeCode(user.app_metadata?.[PENDING_REF_KEY] as string | undefined)
    const base: AttributeInput = {
      userId: user.id,
      email: user.email,
      emailConfirmedAt: user.email_confirmed_at,
      createdAt: user.created_at,
      metadataRef: typeof meta?.ref_code === "string" ? meta.ref_code : null,
      explicitRef: request.nextUrl.searchParams.get(REF_PARAM),
      cookieRef: request.cookies.get(REF_COOKIE)?.value ?? null,
      ip: await getClientIp(),
      userAgent: request.headers.get("user-agent"),
    }
    const store = supabaseReferralStore(admin)
    const withTimeout = (input: AttributeInput) => Promise.race([
      attributeReferral(store, hash, input),
      new Promise<AttributeOutcome>(resolve => setTimeout(() => resolve({ outcome: "error" }), ATTRIBUTION_TIMEOUT_MS)),
    ])

    let outcome = await withTimeout(base)
    // A code kept from an earlier sign-up that could not be recorded then.
    if (pending && (outcome.outcome === "not_new" || outcome.outcome === "no_code")) {
      outcome = await withTimeout({ ...base, metadataRef: null, explicitRef: pending, cookieRef: null, lateClaim: true })
    }

    if (SETTLED.has(outcome.outcome)) {
      response.cookies.set(REF_COOKIE, "", { path: "/", maxAge: 0 })
      if (pending) await setPendingCode(admin, user.id, null)
    } else if (outcome.outcome === "disabled" || outcome.outcome === "error") {
      // Keep the code only for a genuine sign-up, never for an old account
      // that merely signed in through someone's link. A code already kept stays.
      const code = chooseReferralCode(base)
      if (code && !pending && isFreshSignup(user.created_at, user.email_confirmed_at, Date.now())) {
        await setPendingCode(admin, user.id, code)
      }
    }
    return outcome
  } catch (err) {
    console.error("[referrals] attach failed:", err instanceof Error ? err.message : err)
    return { outcome: "error" }
  }
}

async function setPendingCode(admin: SupabaseClient, userId: string, code: string | null): Promise<void> {
  // app_metadata is merged key by key, so other keys (provider, roles) stay.
  const { error } = await admin.auth.admin.updateUserById(userId, { app_metadata: { [PENDING_REF_KEY]: code } })
  if (error) console.error("[referrals] could not update the pending code:", error.message)
}
