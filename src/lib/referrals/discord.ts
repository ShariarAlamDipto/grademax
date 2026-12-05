import { SOCIAL_PROFILES } from "@/lib/social"

// Campus Ambassadors must join the GradeMax Discord. The username is checked
// by an admin against the server's member list before approving.

export const DISCORD_INVITE_URL = SOCIAL_PROFILES.find(p => p.id === "discord")?.url ?? "https://discord.gg/kHJNb7khar"

/** Same pattern as the CHECK on ambassador_applications.discord_username in 50_referrals.sql. */
export const DISCORD_USERNAME_RE = /^[a-z0-9_.]{2,32}(#[0-9]{4})?$/

/**
 * A Discord username in stored form (lower case, no leading "@"), or null if it
 * cannot be one. New-style names are 2-32 of a-z 0-9 _ . ; old ones end in #1234.
 */
export function normalizeDiscordUsername(raw: unknown): string | null {
  if (typeof raw !== "string") return null
  const value = raw.trim().replace(/^@/, "").toLowerCase()
  return DISCORD_USERNAME_RE.test(value) ? value : null
}
