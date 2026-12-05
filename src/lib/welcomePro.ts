import type { SupabaseClient } from "@supabase/supabase-js"
import { computeProUntil } from "./toolLimits"

// Every new student gets a 7-day Pro Student Pack the first time they sign in
// (cut from 15 on 5 Dec 2026, before it was ever deployed).
// "New" means the profile has never held a pack (pro_until IS NULL): every
// student who existed before 29 Nov 2026 already has a pro_until from the bulk
// grant, so nobody gets this twice and an expired pack is never renewed.
export const WELCOME_PRO_DAYS = 7

export interface WelcomeProProfile {
  role: string | null
  pro_until: string | null
}

// The pro_until to give this profile, or null when it gets no welcome pack.
export function welcomeProUntil(profile: WelcomeProProfile | null, now: number = Date.now()): string | null {
  if (!profile) return null
  if (profile.role && profile.role !== "student") return null
  if (profile.pro_until) return null
  return computeProUntil(null, WELCOME_PRO_DAYS, now)
}

// Grants the welcome pack. `db` must be the service-role client: the
// profiles guard trigger rejects pro_until changes from a user's own session.
// The update is guarded on pro_until still being NULL, so two sign-ins racing
// each other cannot both write. Returns the new pro_until, or null.
export async function grantWelcomePro(db: SupabaseClient, userId: string): Promise<string | null> {
  const { data: profile, error: readError } = await db
    .from("profiles")
    .select("role, pro_until")
    .eq("id", userId)
    .maybeSingle()
  if (readError) throw new Error(`welcome Pro: profile read failed: ${readError.message}`)

  const proUntil = welcomeProUntil(profile as WelcomeProProfile | null)
  if (!proUntil) return null

  const { data, error } = await db
    .from("profiles")
    .update({ pro_until: proUntil })
    .eq("id", userId)
    .is("pro_until", null)
    .select("id")
  if (error) throw new Error(`welcome Pro: update failed: ${error.message}`)
  return data && data.length > 0 ? proUntil : null
}
