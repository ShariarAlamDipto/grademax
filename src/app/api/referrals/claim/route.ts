import { NextResponse } from "next/server"
import { z } from "zod"
import { requireAuth } from "@/lib/apiAuth"
import { getSupabaseAdmin } from "@/lib/supabaseAdmin"
import { checkRateLimit, getClientIp } from "@/lib/store/rateLimit"
import { claimReply } from "@/lib/referrals/claim"
import { normalizeCode } from "@/lib/referrals/code"
import { FRIEND_BONUS_DAYS, PENDING_REF_KEY } from "@/lib/referrals/constants"
import { isMissingReferralSchema, NOT_SWITCHED_ON } from "@/lib/referrals/errors"
import { isNewAccountEligible } from "@/lib/referrals/evaluate"
import { getReferralHasher } from "@/lib/referrals/hash"
import { attributeReferral } from "@/lib/referrals/service"
import { supabaseReferralStore } from "@/lib/referrals/store"

export const dynamic = "force-dynamic"

const TRY_AGAIN = "We couldn't add the code just now. Please try again in a moment."
const NOT_A_CODE = "That doesn't look like a referral code. Codes have 8 letters and numbers."
const bodySchema = z.object({ code: z.string().max(32) })

// A new student (first 7 days) types the code of the friend who sent them.
// Covers the sign-ups a link cannot catch: a code shared by word of mouth, a
// link opened in another browser, or a Google sign-in started from another page.
// Every limit of a link sign-up still applies (see migration 52).
export async function POST(req: Request) {
  const auth = await requireAuth()
  if ("error" in auth) return auth.error
  const user = auth.user

  if (!(await checkRateLimit("referralClaim", user.id))) {
    return NextResponse.json({ success: false, error: "Too many attempts. Please try again in an hour." }, { status: 429 })
  }

  let body: unknown
  try {
    body = await req.json()
  } catch {
    return NextResponse.json({ success: false, error: "Invalid JSON body" }, { status: 400 })
  }
  const parsed = bodySchema.safeParse(body)
  const code = parsed.success ? normalizeCode(parsed.data.code) : null
  if (!code) return NextResponse.json({ success: false, error: NOT_A_CODE }, { status: 400 })

  const db = getSupabaseAdmin()
  if (!db) {
    console.error("[referrals/claim] service-role client is not configured")
    return NextResponse.json({ success: false, error: TRY_AGAIN }, { status: 500 })
  }

  try {
    const { data: profile, error: profileError } = await db
      .from("profiles").select("role").eq("id", user.id).maybeSingle()
    if (profileError) throw profileError
    if (profile?.role && profile.role !== "student") {
      return NextResponse.json({ success: false, error: "Only student accounts can add a friend's code." }, { status: 403 })
    }

    const { data: existing, error: existingError } = await db
      .from("referrals").select("id").eq("referred_id", user.id).limit(1)
    if (existingError) throw existingError
    if (existing && existing.length > 0) {
      return NextResponse.json({ success: false, error: "You have already joined through a friend's code." }, { status: 409 })
    }
    if (!isNewAccountEligible(user.created_at, Date.now())) {
      return NextResponse.json({ success: false, error: "A friend's code can only be added in your first 7 days on GradeMax." }, { status: 422 })
    }

    const outcome = await attributeReferral(supabaseReferralStore(db), getReferralHasher(), {
      userId: user.id,
      email: user.email,
      emailConfirmedAt: user.email_confirmed_at,
      createdAt: user.created_at,
      metadataRef: null,
      explicitRef: code,
      cookieRef: null,
      lateClaim: true,
      ip: await getClientIp(),
      userAgent: req.headers.get("user-agent"),
    })

    if (outcome.outcome === "disabled") {
      // Switched off on the server for now: keep the code; the next sign-in records it.
      const { error } = await db.auth.admin.updateUserById(user.id, { app_metadata: { [PENDING_REF_KEY]: code } })
      if (error) {
        console.error("[referrals/claim] could not keep the code:", error.message)
        return NextResponse.json({ success: false, error: TRY_AGAIN }, { status: 503 })
      }
    }

    const reply = claimReply(outcome, FRIEND_BONUS_DAYS)
    return NextResponse.json(
      reply.ok ? { success: true, data: { message: reply.message } } : { success: false, error: reply.message },
      { status: reply.status }
    )
  } catch (err) {
    const e = err as { code?: string; message?: string }
    if (isMissingReferralSchema(e)) {
      return NextResponse.json({ success: false, error: NOT_SWITCHED_ON }, { status: 503 })
    }
    console.error("[referrals/claim]", e.message ?? err)
    return NextResponse.json({ success: false, error: TRY_AGAIN }, { status: 500 })
  }
}
