import { NextResponse } from "next/server"
import { z } from "zod"
import { requireAuth } from "@/lib/apiAuth"
import { getSupabaseAdmin } from "@/lib/supabaseAdmin"
import { checkRateLimit } from "@/lib/store/rateLimit"
import { isMissingReferralSchema, NOT_SWITCHED_ON } from "@/lib/referrals/errors"
import { ensureReferralProfile } from "@/lib/referrals/store"
import { normalizeDiscordUsername } from "@/lib/referrals/discord"

export const dynamic = "force-dynamic"

const FAILED = "We couldn't save your application. Please try again in a moment."

const applicationSchema = z.object({
  institutionType: z.enum(["school", "coaching"], { message: "Please choose whether you are from a school or a coaching centre" }),
  school: z.string().trim().min(2, "Please enter the name of your school or coaching centre").max(120),
  yearLevel: z.string().trim().max(60).optional().nullable(),
  reason: z.string().trim().min(20, "Please tell us a little more (at least 20 characters)").max(1000),
  socialConsent: z.boolean().default(false),
  discordUsername: z.string().transform((v, ctx) => {
    const name = normalizeDiscordUsername(v)
    if (!name) ctx.addIssue({ code: "custom", message: "Please enter your Discord username (for example sam_khan)" })
    return name ?? ""
  }),
  joinedDiscord: z.literal(true, { message: "Please join the GradeMax Discord server first" }),
})

export async function POST(req: Request) {
  const auth = await requireAuth()
  if ("error" in auth) return auth.error

  if (!(await checkRateLimit("referralApply", auth.user.id))) {
    return NextResponse.json({ success: false, error: "Too many attempts. Please try again later." }, { status: 429 })
  }

  let body: unknown
  try {
    body = await req.json()
  } catch {
    return NextResponse.json({ success: false, error: "Invalid JSON body" }, { status: 400 })
  }
  const parsed = applicationSchema.safeParse(body)
  if (!parsed.success) {
    return NextResponse.json({ success: false, error: parsed.error.issues[0]?.message ?? "Invalid input" }, { status: 400 })
  }

  const db = getSupabaseAdmin()
  if (!db) {
    console.error("[referrals/apply] service-role client is not configured")
    return NextResponse.json({ success: false, error: FAILED }, { status: 500 })
  }

  try {
    const { data: profile, error: profileError } = await db
      .from("profiles").select("role").eq("id", auth.user.id).maybeSingle()
    if (profileError) throw profileError
    if (profile?.role && profile.role !== "student") {
      return NextResponse.json({ success: false, error: "Only students can apply." }, { status: 403 })
    }

    const rp = await ensureReferralProfile(db, auth.user.id)
    if (rp.tier === "ambassador") {
      return NextResponse.json({ success: false, error: "You are already a Campus Ambassador." }, { status: 409 })
    }

    const { error } = await db.from("ambassador_applications").insert({
      user_id: auth.user.id,
      institution_type: parsed.data.institutionType,
      school: parsed.data.school,
      year_level: parsed.data.yearLevel || null,
      reason: parsed.data.reason,
      social_consent: parsed.data.socialConsent,
      discord_username: parsed.data.discordUsername,
    })
    if (error?.code === "23505") {
      return NextResponse.json({ success: false, error: "You already have an application waiting for review." }, { status: 409 })
    }
    if (error) throw error
    return NextResponse.json({ success: true })
  } catch (err) {
    const e = err as { code?: string; message?: string }
    if (isMissingReferralSchema(e)) {
      return NextResponse.json({ success: false, error: NOT_SWITCHED_ON }, { status: 503 })
    }
    console.error("[referrals/apply]", e.message ?? err)
    return NextResponse.json({ success: false, error: FAILED }, { status: 500 })
  }
}
