// Grant every student a Pro Student Pack of N days (default 15).
//
//   node --env-file=.env.local scripts/grant-pro-everyone.mjs             # dry run
//   node --env-file=.env.local scripts/grant-pro-everyone.mjs --execute   # write
//   options: --days 15|30   --include-staff (admins/teachers too; they are unlimited anyway)
//            --stack (also extend students whose pack is still active)
//
// By default only students WITHOUT an active pack are granted, so running it
// again (for example for new sign-ups) never gives anyone a second N days.
// With --stack, an active pack is extended from its current expiry, the same
// rule as the admin grant (src/lib/toolLimits.ts computeProUntil). Every row is backed up first, each update is guarded on the old
// pro_until, and the rows are re-read afterwards. Only accounts with a
// profiles row (people who have signed in at least once) can be granted.
import { createClient } from "@supabase/supabase-js"
import { mkdirSync, writeFileSync } from "node:fs"
import { join } from "node:path"

const DAY_MS = 24 * 60 * 60 * 1000
const ALLOWED_DAYS = [15, 30]
const PAGE = 1000

const args = process.argv.slice(2)
const execute = args.includes("--execute")
const includeStaff = args.includes("--include-staff")
const stack = args.includes("--stack")
const daysArg = args.includes("--days") ? Number(args[args.indexOf("--days") + 1]) : 15
if (!ALLOWED_DAYS.includes(daysArg)) {
  console.error(`--days must be one of ${ALLOWED_DAYS.join(", ")}`)
  process.exit(1)
}

const url = process.env.NEXT_PUBLIC_SUPABASE_URL
const key = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SERVICE_KEY
if (!url || !key) {
  console.error("NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required (use --env-file=.env.local)")
  process.exit(1)
}
const db = createClient(url, key, { auth: { persistSession: false } })

function computeProUntil(current, days, now) {
  const existing = current ? Date.parse(current) : NaN
  const start = Number.isNaN(existing) || existing < now ? now : existing
  return new Date(start + days * DAY_MS).toISOString()
}

async function readAllProfiles() {
  const rows = []
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await db
      .from("profiles")
      .select("id, email, role, pro_until")
      .order("id")
      .range(from, from + PAGE - 1)
    if (error) throw new Error(`profiles read failed: ${error.message}`)
    rows.push(...data)
    if (data.length < PAGE) return rows
  }
}

async function main() {
  const now = Date.now()
  const profiles = await readAllProfiles()
  const byRole = profiles.reduce((acc, p) => ({ ...acc, [p.role || "student"]: (acc[p.role || "student"] || 0) + 1 }), {})
  const isActive = (p) => !!p.pro_until && Date.parse(p.pro_until) > now
  const eligible = profiles.filter((p) => includeStaff || !p.role || p.role === "student")
  const targets = eligible.filter((p) => stack || !isActive(p))
  const plan = targets.map((p) => ({
    id: p.id,
    email: p.email,
    role: p.role,
    old_pro_until: p.pro_until,
    new_pro_until: computeProUntil(p.pro_until, daysArg, now),
    extends_active: !!p.pro_until && Date.parse(p.pro_until) > now,
  }))

  console.log(`profiles: ${profiles.length} by role ${JSON.stringify(byRole)}`)
  console.log(`skipped (already Pro): ${eligible.length - targets.length}`)
  console.log(`granting ${daysArg} days to ${plan.length} ${includeStaff ? "accounts" : "students"}`)
  console.log(`  start fresh: ${plan.filter((p) => !p.extends_active).length}, extend an active pack: ${plan.filter((p) => p.extends_active).length}`)
  for (const p of plan.slice(0, 5)) console.log(`  e.g. ${p.old_pro_until ?? "none"} -> ${p.new_pro_until}`)

  if (!execute) {
    console.log("\nDry run only. Re-run with --execute to write.")
    return
  }

  const stamp = new Date(now).toISOString().replace(/[:.]/g, "-")
  const dir = join("data", "backups", `pro_grant_all_${stamp}`)
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, "profiles_before.json"), JSON.stringify(profiles, null, 2))
  writeFileSync(join(dir, "plan.json"), JSON.stringify(plan, null, 2))
  console.log(`backup: ${dir}`)

  let ok = 0
  const conflicts = []
  const failures = []
  for (const p of plan) {
    const base = db.from("profiles").update({ pro_until: p.new_pro_until }).eq("id", p.id)
    const guarded = p.old_pro_until === null ? base.is("pro_until", null) : base.eq("pro_until", p.old_pro_until)
    const { data, error } = await guarded.select("id")
    if (error) failures.push({ id: p.id, error: error.message })
    else if (!data || data.length === 0) conflicts.push(p.id)
    else ok++
  }

  // Re-read and verify every planned row.
  const after = await readAllProfiles()
  const afterById = new Map(after.map((p) => [p.id, p.pro_until]))
  const mismatched = plan.filter((p) => {
    const v = afterById.get(p.id)
    return !v || Date.parse(v) !== Date.parse(p.new_pro_until)
  }).filter((p) => !conflicts.includes(p.id) && !failures.some((f) => f.id === p.id))

  writeFileSync(join(dir, "result.json"), JSON.stringify({ ok, conflicts, failures, mismatched: mismatched.map((p) => p.id) }, null, 2))

  await db.from("admin_audit_log").insert({
    admin_email: process.env.SUPER_ADMIN_EMAIL || "script",
    action: "grant_pro_pack_bulk",
    entity_type: "user",
    entity_id: "all-students",
    details: { days: daysArg, granted: ok, conflicts: conflicts.length, failures: failures.length, backup: dir },
  }).then(({ error }) => { if (error) console.error("audit log insert failed:", error.message) })

  console.log(`updated ${ok}/${plan.length}; conflicts ${conflicts.length}; failures ${failures.length}; verify mismatches ${mismatched.length}`)
  if (failures.length || mismatched.length) process.exitCode = 1
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err)
  process.exit(1)
})
