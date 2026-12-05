import type { NextRequest, NextResponse } from "next/server"
import type { SupabaseClient, User } from "@supabase/supabase-js"
import { getClientIp } from "@/lib/store/rateLimit"
import { REF_COOKIE } from "./constants"
import { getReferralHasher } from "./hash"
import { attributeReferral, type AttributeOutcome } from "./service"
import { supabaseReferralStore } from "./store"

let warnedNoSecret = false

// Sign-in must never wait on the referral program for long.
const ATTRIBUTION_TIMEOUT_MS = 4000

/**
 * Runs the referral attribution for a just-signed-in user. Call it AFTER the
 * welcome pack has been granted. Never throws and never blocks sign-in. Clears
 * the referral cookie once it has done its job.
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
    const attribution = attributeReferral(supabaseReferralStore(admin), hash, {
      userId: user.id,
      email: user.email,
      emailConfirmedAt: user.email_confirmed_at,
      createdAt: user.created_at,
      metadataRef: typeof meta?.ref_code === "string" ? meta.ref_code : null,
      cookieRef: request.cookies.get(REF_COOKIE)?.value ?? null,
      ip: await getClientIp(),
      userAgent: request.headers.get("user-agent"),
    })
    const timeout = new Promise<AttributeOutcome>(resolve =>
      setTimeout(() => resolve({ outcome: "error" }), ATTRIBUTION_TIMEOUT_MS))
    const outcome = await Promise.race([attribution, timeout])
    if (outcome.outcome === "recorded" || outcome.outcome === "unknown_code" || outcome.outcome === "not_new") {
      response.cookies.set(REF_COOKIE, "", { path: "/", maxAge: 0 })
    }
    return outcome
  } catch (err) {
    console.error("[referrals] attach failed:", err instanceof Error ? err.message : err)
    return { outcome: "error" }
  }
}
