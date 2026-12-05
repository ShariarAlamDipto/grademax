import { test } from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { DISCORD_INVITE_URL, DISCORD_USERNAME_RE, normalizeDiscordUsername } from "../src/lib/referrals/discord"

test("Discord usernames are stored lower case without the @", () => {
  assert.equal(normalizeDiscordUsername("  @Sam_Khan "), "sam_khan")
  assert.equal(normalizeDiscordUsername("rafi.07"), "rafi.07")
  assert.equal(normalizeDiscordUsername("OldName#1234"), "oldname#1234")
})

test("anything that cannot be a Discord username is refused", () => {
  for (const bad of ["", "a", "x".repeat(33), "has space", "emoji😀", "name#12", "name#12345", "https://discord.gg/abc", null, 42, undefined]) {
    assert.equal(normalizeDiscordUsername(bad), null, String(bad))
  }
})

test("the app and the database accept exactly the same usernames", () => {
  const sql = readFileSync(join(__dirname, "..", "supabase", "migrations", "50_referrals.sql"), "utf8")
  const m = sql.match(/discord_username ~ '([^']+)'/)
  assert.ok(m, "CHECK on discord_username not found in 50_referrals.sql")
  assert.equal(m[1], DISCORD_USERNAME_RE.source)
})

test("the ambassador Discord link is the site's Discord invite", () => {
  assert.match(DISCORD_INVITE_URL, /^https:\/\/discord\.gg\/[A-Za-z0-9]+$/)
})
