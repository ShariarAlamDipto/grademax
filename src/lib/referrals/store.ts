import { randomInt } from "node:crypto"
import type { SupabaseClient } from "@supabase/supabase-js"
import { generateReferralCode } from "./code"
import type { RecordParams, RecordResult, ReferralStore } from "./service"
import type { ReferralTier } from "./constants"

// Supabase-backed storage. `db` must be the service-role client: every
// referral table is locked to it (RLS on, no client policies).

export function supabaseReferralStore(db: SupabaseClient): ReferralStore {
  return {
    async findReferrerByCode(code) {
      const { data, error } = await db
        .from("referral_profiles")
        .select("user_id, status")
        .eq("code", code)
        .maybeSingle()
      if (error) throw new Error(`referral lookup failed: ${error.message}`)
      if (!data || data.status !== "active") return null
      const { data: profile, error: profileError } = await db
        .from("profiles")
        .select("email")
        .eq("id", data.user_id)
        .maybeSingle()
      if (profileError) throw new Error(`referrer profile read failed: ${profileError.message}`)
      return { userId: data.user_id as string, email: (profile?.email as string | null) ?? null }
    },

    async record(p: RecordParams): Promise<RecordResult> {
      const { data, error } = await db.rpc("referral_record", {
        p_referrer: p.referrerId,
        p_referred: p.referredId,
        p_code: p.code,
        p_email_hash: p.emailHash,
        p_ip_hash: p.ipHash,
        p_ua_hash: p.uaHash,
        p_precheck: p.precheck,
        p_email_domain: p.emailDomain,
        p_ip_velocity: p.ipVelocity,
        p_late_claim: p.lateClaim,
      })
      if (error) throw new Error(`referral_record failed: ${error.message}`)
      const row = Array.isArray(data) ? data[0] : data
      return {
        status: String(row?.status ?? "error"),
        daysAwarded: Number(row?.days_awarded ?? 0),
        reason: (row?.reason as string | null) ?? null,
        friendDays: Number(row?.friend_days_awarded ?? 0),
      }
    },
  }
}

export interface ReferralProfileRow {
  user_id: string
  code: string
  tier: ReferralTier
  status: "active" | "suspended"
  ambassador_since: string | null
  social_mention_ok: boolean
}

const PROFILE_COLUMNS = "user_id, code, tier, status, ambassador_since, social_mention_ok"

/** The user's referral profile, created on first use with a fresh random code. */
export async function ensureReferralProfile(db: SupabaseClient, userId: string): Promise<ReferralProfileRow> {
  const existing = await db.from("referral_profiles").select(PROFILE_COLUMNS).eq("user_id", userId).maybeSingle()
  if (existing.error) throw new Error(`referral profile read failed: ${existing.error.message}`)
  if (existing.data) return existing.data as ReferralProfileRow

  for (let attempt = 0; attempt < 8; attempt++) {
    const code = generateReferralCode(randomInt)
    const { data, error } = await db
      .from("referral_profiles")
      .insert({ user_id: userId, code })
      .select(PROFILE_COLUMNS)
      .maybeSingle()
    if (data) return data as ReferralProfileRow
    if (error?.code === "23505") {
      // Either another request created this user's row, or the code collided.
      const again = await db.from("referral_profiles").select(PROFILE_COLUMNS).eq("user_id", userId).maybeSingle()
      if (again.data) return again.data as ReferralProfileRow
      continue
    }
    if (error) throw new Error(`referral profile create failed: ${error.message}`)
  }
  throw new Error("referral profile create failed: could not find a free code")
}
