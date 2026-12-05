import { NextResponse } from "next/server"
import { z } from "zod"
import type { SupabaseClient } from "@supabase/supabase-js"
import { requireAdmin } from "@/lib/apiAuth"
import { getSupabaseAdmin } from "@/lib/supabaseAdmin"
import { logAdminAction } from "@/lib/auditLog"
import { isMissingReferralSchema, NOT_SWITCHED_ON } from "@/lib/referrals/errors"

export const dynamic = "force-dynamic"

const FAILED = "The referral request failed. Check the server log."
const VIEWS = ["applications", "held", "ambassadors", "recent", "totals"] as const

interface TotalsRow { referrer_id: string | null; status: string; days_awarded: number | null }

/** Lifetime signups per referrer. Counts keep growing past the 180-day Pro ceiling. */
async function referrerTotals(db: SupabaseClient) {
  const PAGE = 1000
  const rows: TotalsRow[] = []
  for (let from = 0; from < 100_000; from += PAGE) {
    const { data, error } = await db.from("referrals")
      .select("referrer_id, status, days_awarded")
      .not("referrer_id", "is", null)
      .order("created_at", { ascending: true }).order("id", { ascending: true })
      .range(from, from + PAGE - 1)
    if (error) throw error
    rows.push(...((data ?? []) as TotalsRow[]))
    if ((data ?? []).length < PAGE) break
  }
  const byReferrer = new Map<string, { rewarded: number; capped: number; held: number; voided: number; days: number }>()
  for (const r of rows) {
    if (!r.referrer_id || r.status === "rejected") continue
    const t = byReferrer.get(r.referrer_id) ?? { rewarded: 0, capped: 0, held: 0, voided: 0, days: 0 }
    if (r.status === "rewarded") { t.rewarded++; t.days += r.days_awarded ?? 0 }
    else if (r.status === "capped") t.capped++
    else if (r.status === "held") t.held++
    else if (r.status === "voided") t.voided++
    byReferrer.set(r.referrer_id, t)
  }
  return [...byReferrer.entries()]
    .map(([referrer_id, t]) => ({ referrer_id, ...t, total: t.rewarded + t.capped }))
    .sort((a, b) => b.total - a.total)
}

async function personMap(db: SupabaseClient, ids: Array<string | null | undefined>) {
  const unique = [...new Set(ids.filter((id): id is string => !!id))]
  if (unique.length === 0) return new Map<string, { email: string | null; full_name: string | null }>()
  const { data, error } = await db.from("profiles").select("id, email, full_name").in("id", unique)
  if (error) throw error
  return new Map((data ?? []).map(p => [p.id as string, { email: p.email as string | null, full_name: p.full_name as string | null }]))
}

export async function GET(request: Request) {
  const auth = await requireAdmin()
  if ("error" in auth) return auth.error
  const db = getSupabaseAdmin()
  if (!db) return NextResponse.json({ error: FAILED }, { status: 500 })

  const view = new URL(request.url).searchParams.get("view") ?? "applications"
  if (!(VIEWS as readonly string[]).includes(view)) {
    return NextResponse.json({ error: "Unknown view" }, { status: 400 })
  }

  try {
    if (view === "applications") {
      const { data, error } = await db.from("ambassador_applications").select("*")
        .eq("status", "pending").order("created_at", { ascending: true }).limit(200)
      if (error) throw error
      const people = await personMap(db, (data ?? []).map(r => r.user_id))
      return NextResponse.json({ items: (data ?? []).map(r => ({ ...r, person: people.get(r.user_id) ?? null })) })
    }

    if (view === "totals") {
      const totals = await referrerTotals(db)
      const people = await personMap(db, totals.map(t => t.referrer_id))
      return NextResponse.json({ items: totals.map(t => ({ ...t, id: t.referrer_id, person: people.get(t.referrer_id) ?? null })) })
    }

    if (view === "ambassadors") {
      const { data, error } = await db.from("referral_profiles").select("*")
        .eq("tier", "ambassador").order("ambassador_since", { ascending: false }).limit(500)
      if (error) throw error
      const people = await personMap(db, (data ?? []).map(r => r.user_id))
      return NextResponse.json({ items: (data ?? []).map(r => ({ ...r, person: people.get(r.user_id) ?? null })) })
    }

    const query = db.from("referrals")
      .select("id, referrer_id, referred_id, status, reason, tier_at_signup, days_awarded, created_at, decided_at")
      .order("created_at", { ascending: false }).limit(200)
    const { data, error } = view === "held" ? await query.eq("status", "held") : await query
    if (error) throw error
    const people = await personMap(db, (data ?? []).flatMap(r => [r.referrer_id, r.referred_id]))
    return NextResponse.json({
      items: (data ?? []).map(r => ({
        ...r,
        referrer: r.referrer_id ? people.get(r.referrer_id) ?? null : null,
        referred: r.referred_id ? people.get(r.referred_id) ?? null : null,
      })),
    })
  } catch (err) {
    const e = err as { code?: string; message?: string }
    if (isMissingReferralSchema(e)) return NextResponse.json({ error: NOT_SWITCHED_ON }, { status: 503 })
    console.error("[admin/referrals GET]", e.message ?? err)
    return NextResponse.json({ error: FAILED }, { status: 500 })
  }
}

const actionSchema = z.object({
  action: z.enum([
    "approve_application", "reject_application",
    "release", "reject", "void",
    "suspend", "reinstate", "demote",
  ]),
  id: z.string().uuid(),
  note: z.string().trim().max(200).optional(),
})

export async function POST(req: Request) {
  const auth = await requireAdmin()
  if ("error" in auth) return auth.error
  const db = getSupabaseAdmin()
  if (!db) return NextResponse.json({ error: FAILED }, { status: 500 })

  let body: unknown
  try { body = await req.json() } catch { return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 }) }
  const parsed = actionSchema.safeParse(body)
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Invalid input" }, { status: 400 })
  const { action, id, note } = parsed.data

  try {
    let result: unknown = { ok: true }
    switch (action) {
      case "approve_application": {
        const { data, error } = await db.rpc("ambassador_approve", { p_application: id, p_admin: auth.user.id })
        if (error) throw error
        if (data !== true) return NextResponse.json({ error: "That application is no longer pending." }, { status: 409 })
        break
      }
      case "reject_application": {
        const { data, error } = await db.from("ambassador_applications")
          .update({ status: "rejected", admin_note: note ?? null, reviewed_by: auth.user.id, reviewed_at: new Date().toISOString() })
          .eq("id", id).eq("status", "pending").select("id")
        if (error) throw error
        if (!data || data.length === 0) return NextResponse.json({ error: "That application is no longer pending." }, { status: 409 })
        break
      }
      case "release": {
        const { data, error } = await db.rpc("referral_release", { p_referral: id })
        if (error) throw error
        result = { ok: true, outcome: Array.isArray(data) ? data[0] : data }
        break
      }
      case "reject": {
        const { data, error } = await db.rpc("referral_reject", { p_referral: id, p_reason: note ?? "admin_rejected" })
        if (error) throw error
        if (data !== true) return NextResponse.json({ error: "That referral is not waiting for review." }, { status: 409 })
        break
      }
      case "void": {
        const { data, error } = await db.rpc("referral_void", { p_referral: id, p_reason: note ?? "admin_voided" })
        if (error) throw error
        if (data !== true) return NextResponse.json({ error: "That referral cannot be voided (not found, refused or already reversed)." }, { status: 409 })
        break
      }
      // The id of the next three is the student's user id.
      case "suspend": {
        const { data, error } = await db.from("referral_profiles").update({ status: "suspended" }).eq("user_id", id).select("user_id")
        if (error) throw error
        if (!data || data.length === 0) return NextResponse.json({ error: "No such referral profile." }, { status: 404 })
        break
      }
      case "reinstate": {
        const { data, error } = await db.from("referral_profiles").update({ status: "active" }).eq("user_id", id).select("user_id")
        if (error) throw error
        if (!data || data.length === 0) return NextResponse.json({ error: "No such referral profile." }, { status: 404 })
        break
      }
      case "demote": {
        const { data, error } = await db.from("referral_profiles")
          .update({ tier: "member", ambassador_since: null, social_mention_ok: false }).eq("user_id", id).select("user_id")
        if (error) throw error
        if (!data || data.length === 0) return NextResponse.json({ error: "No such referral profile." }, { status: 404 })
        break
      }
    }
    await logAdminAction({
      admin_email: auth.user.email ?? null,
      action: `referral_${action}`,
      entity_type: "referral",
      entity_id: id,
      details: note ? { note } : undefined,
    })
    return NextResponse.json(result)
  } catch (err) {
    const e = err as { code?: string; message?: string }
    if (isMissingReferralSchema(e)) return NextResponse.json({ error: NOT_SWITCHED_ON }, { status: 503 })
    console.error(`[admin/referrals ${action}]`, e.message ?? err)
    return NextResponse.json({ error: FAILED }, { status: 500 })
  }
}
