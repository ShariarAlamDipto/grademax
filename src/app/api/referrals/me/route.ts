import { NextResponse } from "next/server"
import { requireAuth } from "@/lib/apiAuth"
import { getSupabaseAdmin } from "@/lib/supabaseAdmin"
import { publicOrigin } from "@/lib/safeRedirect"
import { evaluateReferralBadge } from "@/lib/referrals/badges"
import { FRIEND_BONUS_DAYS, MAX_DAYS_AHEAD, MONTHLY_CAP, PENDING_REF_KEY, REFERRAL_DAYS } from "@/lib/referrals/constants"
import { isNewAccountEligible } from "@/lib/referrals/evaluate"
import { isMissingReferralSchema, NOT_SWITCHED_ON } from "@/lib/referrals/errors"
import { summarizeReferrals, type ReferralRow } from "@/lib/referrals/stats"
import { ensureReferralProfile } from "@/lib/referrals/store"

export const dynamic = "force-dynamic"

const FAILED = "We couldn't load your referral details. Please try again in a moment."

// The signed-in student's own referral dashboard data. Never contains another
// person's name, email or the reason a referral was refused.
export async function GET(request: Request) {
  const auth = await requireAuth()
  if ("error" in auth) return auth.error
  const db = getSupabaseAdmin()
  if (!db) {
    console.error("[referrals/me] service-role client is not configured")
    return NextResponse.json({ success: false, error: FAILED }, { status: 500 })
  }

  try {
    const { data: profile, error: profileError } = await db
      .from("profiles")
      .select("role, pro_until, full_name")
      .eq("id", auth.user.id)
      .maybeSingle()
    if (profileError) throw profileError
    if (profile?.role && profile.role !== "student") {
      return NextResponse.json({ success: true, data: { eligible: false } })
    }

    const rp = await ensureReferralProfile(db, auth.user.id)

    const [referralsRes, applicationRes, joinedRes] = await Promise.all([
      db.from("referrals")
        .select("status, days_awarded, created_at, decided_at")
        .eq("referrer_id", auth.user.id)
        .order("created_at", { ascending: false })
        .limit(2000),
      db.from("ambassador_applications")
        .select("status, created_at, school, institution_type")
        .eq("user_id", auth.user.id)
        .order("created_at", { ascending: false })
        .limit(10),
      // Did this student join through a friend? Status and bonus only, never who.
      db.from("referrals")
        .select("status, friend_days_awarded")
        .eq("referred_id", auth.user.id)
        .limit(1),
    ])
    if (referralsRes.error) throw referralsRes.error
    if (applicationRes.error) throw applicationRes.error
    if (joinedRes.error) throw joinedRes.error
    const joinedRow = joinedRes.data?.[0]
    const pendingCode = typeof auth.user.app_metadata?.[PENDING_REF_KEY] === "string"

    const summary = summarizeReferrals((referralsRes.data ?? []) as ReferralRow[], rp.tier, Date.now())
    const origin = publicOrigin(request)
    const isAmbassador = rp.tier === "ambassador"
    const applications = applicationRes.data ?? []
    const latest = applications[0]
    // The school or coaching centre the ambassador was approved for (printed on the certificate).
    const approved = applications.find(a => a.status === "approved")

    return NextResponse.json({
      success: true,
      data: {
        eligible: true,
        code: rp.code,
        // Lower case avoids a redirect hop through the site's path canonicaliser.
        link: `${origin}/r/${rp.code.toLowerCase()}`,
        tier: rp.tier,
        suspended: rp.status === "suspended",
        daysPerSignup: REFERRAL_DAYS[rp.tier],
        monthlyCap: MONTHLY_CAP[rp.tier],
        maxDaysAhead: MAX_DAYS_AHEAD,
        proUntil: profile?.pro_until ?? null,
        summary,
        badge: evaluateReferralBadge(summary.qualified),
        application: latest ? { status: latest.status, created_at: latest.created_at } : null,
        friendBonusDays: FRIEND_BONUS_DAYS,
        // The student's own side: joined through a friend, or may still add a code.
        joined: joinedRow
          ? { status: joinedRow.status as string, friendDays: Number(joinedRow.friend_days_awarded ?? 0) }
          : null,
        canClaim: !joinedRow && !pendingCode && !!auth.user.email_confirmed_at && isNewAccountEligible(auth.user.created_at, Date.now()),
        claimPending: !joinedRow && pendingCode,
        ambassador: isAmbassador
          ? {
              since: rp.ambassador_since,
              name: profile?.full_name ?? null,
              institution: approved ? { name: approved.school as string, type: approved.institution_type as "school" | "coaching" } : null,
              perks: { earlyAccess: true, certificate: true, socialMention: rp.social_mention_ok },
            }
          : null,
      },
    })
  } catch (err) {
    const e = err as { code?: string; message?: string }
    if (isMissingReferralSchema(e)) {
      return NextResponse.json({ success: false, error: NOT_SWITCHED_ON }, { status: 503 })
    }
    console.error("[referrals/me]", e.message ?? err)
    return NextResponse.json({ success: false, error: FAILED }, { status: 500 })
  }
}
