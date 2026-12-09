// Randomised (seeded) logic tests for the referral app layer: email folding,
// codes and the attribution flow. The database rules are stress-tested
// separately by scripts/stress_referrals_sql.py.
import { test } from "node:test"
import assert from "node:assert/strict"
import { generateReferralCode, normalizeCode, CODE_ALPHABET } from "../src/lib/referrals/code"
import { normalizeEmail } from "../src/lib/referrals/email"
import { makeHasher } from "../src/lib/referrals/hash"
import { attributeReferral, type ReferralStore, type RecordParams } from "../src/lib/referrals/service"
import { PROGRAM_START_ISO, NEW_ACCOUNT_WINDOW_DAYS } from "../src/lib/referrals/constants"

const DAY = 24 * 60 * 60 * 1000
const NOW = Date.parse("2027-01-15T08:00:00Z")

// Small deterministic PRNG so failures can be replayed.
function prng(seed: number) {
  let s = seed >>> 0
  const next = () => {
    s = (s + 0x6d2b79f5) >>> 0
    let t = s
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  return { next, int: (n: number) => Math.floor(next() * n), pick: <T,>(a: readonly T[]) => a[Math.floor(next() * a.length)] }
}

const LOCAL_CHARS = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789._-"
const DOMAINS = ["gmail.com", "googlemail.com", "GMAIL.com", "outlook.com", "school.edu.bd", "yahoo.com", "mail.co"]

function randomLocal(r: ReturnType<typeof prng>) {
  let s = ""
  const n = 1 + r.int(14)
  for (let i = 0; i < n; i++) s += r.pick([...LOCAL_CHARS])
  return s
}

test("fuzz: normalizeEmail is idempotent and never returns a +tag or a Gmail dot", () => {
  const r = prng(1)
  for (let i = 0; i < 50_000; i++) {
    const raw = `${r.next() < 0.1 ? " " : ""}${randomLocal(r)}${r.next() < 0.3 ? "+" + randomLocal(r) : ""}@${r.pick(DOMAINS)}`
    const n = normalizeEmail(raw)
    if (n === null) continue
    assert.equal(normalizeEmail(n), n, raw)
    const [local, domain] = n.split("@")
    assert.ok(!local.includes("+"), raw)
    assert.equal(n, n.toLowerCase())
    if (domain === "gmail.com") assert.ok(!local.includes("."), raw)
    assert.notEqual(domain, "googlemail.com")
  }
})

test("fuzz: every alias of one Gmail address folds to the same value", () => {
  const r = prng(2)
  for (let i = 0; i < 20_000; i++) {
    const base = randomLocal(r).replace(/[.+_-]/g, "") || "x"
    const canonical = normalizeEmail(`${base}@gmail.com`)
    let dotted = ""
    for (const ch of base) dotted += ch + (r.next() < 0.3 ? "." : "")
    const alias = `${r.next() < 0.5 ? dotted.toUpperCase() : dotted}${r.next() < 0.5 ? "+" + randomLocal(r) : ""}@${r.pick(["gmail.com", "googlemail.com", "GoogleMail.com"])}`
    assert.equal(normalizeEmail(alias), canonical, alias)
  }
})

test("fuzz: different mailboxes never fold together", () => {
  const r = prng(3)
  const seen = new Map<string, string>()
  for (let i = 0; i < 30_000; i++) {
    const local = randomLocal(r).replace(/[.+]/g, "") || "y"
    const domain = r.pick(["outlook.com", "school.edu.bd", "yahoo.com"])
    const raw = `${local.toLowerCase()}@${domain}`
    const n = normalizeEmail(raw)!
    const prev = seen.get(n)
    if (prev !== undefined) assert.equal(prev, raw)
    seen.set(n, raw)
  }
})

test("scale: 200,000 generated codes all pass the app and SQL format, and the alphabet is used evenly", () => {
  const sqlRe = /^[2-9A-HJ-NP-Z]{8}$/   // the CHECK in 50_referrals.sql
  const r = prng(4)
  const counts = new Map<string, number>()
  const codes = new Set<string>()
  for (let i = 0; i < 200_000; i++) {
    const c = generateReferralCode(n => r.int(n))
    assert.ok(sqlRe.test(c), c)
    assert.equal(normalizeCode(c.toLowerCase()), c)
    codes.add(c)
    for (const ch of c) counts.set(ch, (counts.get(ch) ?? 0) + 1)
  }
  assert.equal(counts.size, CODE_ALPHABET.length)
  const expected = (200_000 * 8) / CODE_ALPHABET.length
  for (const v of counts.values()) assert.ok(Math.abs(v - expected) / expected < 0.03)
  // Birthday bound at 200k codes in 32^8 is ~0.02 expected collisions; the store retries on any.
  assert.ok(codes.size >= 199_998)
})

test("fuzz: no 0, 1, I or O ever passes as a code, and malformed codes are refused", () => {
  const r = prng(5)
  const all = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz -_/"
  for (let i = 0; i < 50_000; i++) {
    let s = ""
    const n = r.int(12)
    for (let k = 0; k < n; k++) s += r.pick([...all])
    const c = normalizeCode(s)
    if (c === null) continue
    assert.match(c, /^[2-9A-HJ-NP-Z]{8}$/)
    assert.equal(c, s.trim().toUpperCase())
  }
})

test("fuzz: attribution never throws, never reaches storage for an ineligible account, and passes one consistent hash", async () => {
  const r = prng(6)
  const hash = makeHasher("fuzz-secret-0123456789")
  const launch = Date.parse(PROGRAM_START_ISO)
  let recorded = 0
  for (let i = 0; i < 20_000; i++) {
    const calls: RecordParams[] = []
    let lookups = 0
    const behaviour = r.int(10)
    const store: ReferralStore = {
      async findReferrerByCode() {
        lookups++
        if (behaviour === 0) throw new Error("db down")
        if (behaviour === 1) return null
        return { userId: "referrer", email: r.pick(["ref@gmail.com", "r.e.f+x@googlemail.com", null]) }
      },
      async record(p) {
        calls.push(p)
        if (behaviour === 2) throw new Error("rpc failed")
        return { status: "rewarded", daysAwarded: 2, reason: null, friendDays: 3 }
      },
    }
    const createdAt = r.next() < 0.5 ? new Date(NOW - r.int(NEW_ACCOUNT_WINDOW_DAYS * DAY)).toISOString() : r.pick([
      null, "garbage", new Date(launch - DAY).toISOString(),
      new Date(NOW - r.int(NEW_ACCOUNT_WINDOW_DAYS * 2) * DAY - r.int(DAY)).toISOString(),
      new Date(NOW + 2 * DAY).toISOString(),
    ])
    const email = r.pick([null, "", `${randomLocal(r)}@${r.pick(DOMAINS)}`, "ref@gmail.com", "x@mailinator.com"])
    const confirmed = r.next() < 0.8 ? new Date(NOW).toISOString() : null
    const code = r.pick([null, "", "abcd2345", "ABCD2345", "ABCD1234", "toolong12345", " q7nm8kpw "])
    const input = {
      userId: r.pick(["new-user", "referrer"]), email, emailConfirmedAt: confirmed, createdAt,
      metadataRef: r.next() < 0.5 ? code : null, cookieRef: r.next() < 0.5 ? code : null,
      ip: r.pick(["1.2.3.4", "unknown", ""]), userAgent: r.pick([null, "Mozilla"]), now: NOW,
    }
    const out = await attributeReferral(store, r.next() < 0.05 ? null : hash, input)  // never throws

    const created = createdAt ? Date.parse(createdAt) : NaN
    const eligible = !Number.isNaN(created) && created >= launch && created <= NOW + 60_000 && NOW - created <= NEW_ACCOUNT_WINDOW_DAYS * DAY
    if (out.outcome === "disabled") { assert.equal(lookups + calls.length, 0); continue }
    if (!eligible) { assert.equal(out.outcome, "not_new"); assert.equal(lookups, 0); continue }
    if (!confirmed || !email) { assert.equal(out.outcome, "unconfirmed"); assert.equal(lookups, 0); continue }
    if (calls.length) {
      recorded++
      const p = calls[0]
      assert.equal(calls.length, 1)
      assert.equal(p.emailHash, hash(normalizeEmail(email.trim().toLowerCase()) ?? email.trim().toLowerCase()))
      assert.ok(!JSON.stringify(p).includes(email) || email === "", "the raw email never leaves the app")
      assert.equal(p.ipHash === null, input.ip === "unknown" || input.ip === "")
      if (input.userId === "referrer") assert.equal(p.precheck, "self_referral")
    }
  }
  assert.ok(recorded > 1000, `only ${recorded} reached storage: the fuzz is not exercising the flow`)
})
