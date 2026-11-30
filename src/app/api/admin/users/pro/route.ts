import { NextRequest, NextResponse } from "next/server"
import { requireAdmin } from "@/lib/apiAuth"
import { getSupabaseAdmin } from "@/lib/supabaseAdmin"
import { logAdminAction } from "@/lib/auditLog"
import { PRO_PACK_DAYS, PRO_PACK_DAY_OPTIONS, computeProUntil, isProPackDays } from "@/lib/toolLimits"

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

// POST /api/admin/users/pro — grant or revoke a Pro Student Pack (admin only).
// Body: { userId, action: "grant" | "revoke", days?: 15 | 30 } (days defaults
// to 30). A grant runs from now, or from the current expiry when the pack is
// still active, so granting again before it ends adds the days instead of
// losing the remainder. The write is guarded on the value just read, so two
// grants at once cannot overwrite each other (the second gets a 409).
export async function POST(req: NextRequest) {
  const auth = await requireAdmin()
  if ("error" in auth) return auth.error

  // pro_until is guarded against anon/authenticated writes, so this needs the
  // service client.
  const admin = getSupabaseAdmin()
  if (!admin) return NextResponse.json({ error: "Admin client required" }, { status: 500 })

  const body = await req.json().catch(() => null)
  const userId = typeof body?.userId === "string" ? body.userId : ""
  const action = body?.action
  const days = body?.days ?? PRO_PACK_DAYS
  if (!UUID_RE.test(userId) || (action !== "grant" && action !== "revoke")) {
    return NextResponse.json({ error: "userId and action (grant/revoke) required" }, { status: 400 })
  }
  if (action === "grant" && !isProPackDays(days)) {
    return NextResponse.json({ error: `days must be one of ${PRO_PACK_DAY_OPTIONS.join(", ")}` }, { status: 400 })
  }

  const { data: current, error: readError } = await admin
    .from("profiles")
    .select("id, email, pro_until")
    .eq("id", userId)
    .maybeSingle()
  if (readError) {
    console.error("[admin/users/pro] read failed:", readError.message)
    return NextResponse.json(
      { error: "Could not read the profile. Has migration 32 (pro_until) been applied?" },
      { status: 500 },
    )
  }
  if (!current) {
    return NextResponse.json({ error: "User has no profile yet. They need to sign in once first." }, { status: 404 })
  }

  const proUntil = action === "grant" && isProPackDays(days) ? computeProUntil(current.pro_until, days) : null

  // Guard on the old value: only write if nobody changed pro_until since we read it.
  const base = admin.from("profiles").update({ pro_until: proUntil }).eq("id", userId)
  const guarded = current.pro_until === null ? base.is("pro_until", null) : base.eq("pro_until", current.pro_until)
  const { data: updated, error: updateError } = await guarded.select("id")
  if (updateError) {
    console.error("[admin/users/pro] update failed:", updateError.message)
    return NextResponse.json({ error: "Could not update the Pro pack" }, { status: 500 })
  }
  if (!updated || updated.length === 0) {
    return NextResponse.json(
      { error: "This user's Pro pack changed while you were granting it. Refresh and try again." },
      { status: 409 },
    )
  }

  void logAdminAction({
    admin_email: auth.user?.email,
    action: action === "grant" ? "grant_pro_pack" : "revoke_pro_pack",
    entity_type: "user",
    entity_id: userId,
    details: { email: current.email, days: action === "grant" ? days : null, prev_pro_until: current.pro_until, pro_until: proUntil },
  })

  return NextResponse.json({ success: true, userId, pro_until: proUntil })
}
