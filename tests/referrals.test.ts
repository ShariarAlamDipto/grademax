import { test } from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import {
  REFERRAL_DAYS, MONTHLY_CAP, MAX_DAYS_AHEAD, NEW_ACCOUNT_WINDOW_DAYS, PROGRAM_START_ISO,
  VELOCITY_PER_REFERRER, VELOCITY_PER_IP, SIGNUP_WINDOW_MINUTES, FRIEND_BONUS_DAYS,
} from "../src/lib/referrals/constants"
import { claimReply } from "../src/lib/referrals/claim"
import { generateReferralCode, normalizeCode, CODE_ALPHABET } from "../src/lib/referrals/code"
import { normalizeEmail, isDisposableEmail, uncommonDomain } from "../src/lib/referrals/email"
import { isFreshSignup, isNewAccountEligible, staticRejection } from "../src/lib/referrals/evaluate"
import { evaluateReferralBadge, ASTRONOMY_TIERS } from "../src/lib/referrals/badges"
import { makeHasher } from "../src/lib/referrals/hash"
import { attributeReferral, chooseReferralCode, type ReferralStore, type RecordParams } from "../src/lib/referrals/service"

const NOW = Date.parse("2026-12-10T08:00:00Z")
const DAY = 24 * 60 * 60 * 1000
const iso = (ms: number) => new Date(ms).toISOString()

// ── numbers the user decided ────────────────────────────────────────────────
test("reward sizes: member 3 days, ambassador 5 days, ceiling 180 days", () => {
  assert.equal(REFERRAL_DAYS.member, 3)
  assert.equal(REFERRAL_DAYS.ambassador, 5)
  assert.equal(MAX_DAYS_AHEAD, 180)
  assert.ok(MONTHLY_CAP.ambassador > MONTHLY_CAP.member)
})

test("the SQL function carries the same numbers as the TypeScript constants", () => {
  // The rules live in the newest migration that defines referral_tier_rules (51 since 9 Dec 2026).
  const sql = readFileSync(join(__dirname, "../supabase/migrations/51_referral_days.sql"), "utf8")
  const base = readFileSync(join(__dirname, "../supabase/migrations/50_referrals.sql"), "utf8")
  const tuple = (tier: "member" | "ambassador") =>
    new RegExp(`\\('${tier}',\\s*${REFERRAL_DAYS[tier]},\\s*${MONTHLY_CAP[tier]},\\s*${VELOCITY_PER_REFERRER[tier]}\\)`)
  assert.match(sql, tuple("member"))
  assert.match(sql, tuple("ambassador"))
  assert.match(base, new RegExp(`v_ceiling_days\\s+constant int := ${MAX_DAYS_AHEAD};`))
  // App-only numbers (not in SQL): VELOCITY_PER_IP is passed in as a parameter,
  // NEW_ACCOUNT_WINDOW_DAYS and PROGRAM_START_ISO gate the app before any query.
})

// ── codes ───────────────────────────────────────────────────────────────────
test("codes are 8 characters from an alphabet with no look-alikes", () => {
  assert.equal(CODE_ALPHABET.length, 32)
  assert.ok(!/[01IO]/.test(CODE_ALPHABET))
  const code = generateReferralCode(() => 0)
  assert.equal(code.length, 8)
  assert.match(code, /^[2-9A-HJ-NP-Z]{8}$/)
})

test("generated codes use the supplied randomness for every character", () => {
  let i = 0
  const code = generateReferralCode(() => i++ % 32)
  assert.equal(code, CODE_ALPHABET.slice(0, 8))
})

test("normalizeCode accepts valid codes in any case and rejects everything else", () => {
  assert.equal(normalizeCode(" abcd2345 "), "ABCD2345")
  assert.equal(normalizeCode("ABCD234"), null)
  assert.equal(normalizeCode("ABCD23450"), null)
  assert.equal(normalizeCode("ABCD23I5"), null)
  assert.equal(normalizeCode("ABCD23O5"), null)
  assert.equal(normalizeCode("AB'; DROP"), null)
  assert.equal(normalizeCode(null), null)
  assert.equal(normalizeCode(undefined), null)
  assert.equal(normalizeCode(12345678 as unknown as string), null)
})

// ── email normalisation and disposable domains ──────────────────────────────
test("normalizeEmail folds the aliases people use to make second accounts", () => {
  assert.equal(normalizeEmail("Sam.Smith+promo@Gmail.com"), "samsmith@gmail.com")
  assert.equal(normalizeEmail("s.a.m@googlemail.com"), "sam@gmail.com")
  assert.equal(normalizeEmail("  Sam+x@school.edu "), "sam@school.edu")
  assert.equal(normalizeEmail("a.b@school.edu"), "a.b@school.edu") // dots only fold on Gmail
})

test("normalizeEmail returns null for anything that is not one address", () => {
  assert.equal(normalizeEmail(""), null)
  assert.equal(normalizeEmail("nope"), null)
  assert.equal(normalizeEmail("a@b@c.com"), null)
  assert.equal(normalizeEmail("a@"), null)
  assert.equal(normalizeEmail(null), null)
})

test("disposable domains and their subdomains are recognised", () => {
  assert.equal(isDisposableEmail("x@mailinator.com"), true)
  assert.equal(isDisposableEmail("x@sub.mailinator.com"), true)
  assert.equal(isDisposableEmail("x@gmail.com"), false)
  assert.equal(isDisposableEmail("x@notmailinator.com"), false)
})

// ── who may be referred ─────────────────────────────────────────────────────
test("only brand-new accounts created after launch can be referred", () => {
  assert.equal(isNewAccountEligible(iso(NOW - 2 * DAY), NOW), true)
  assert.equal(isNewAccountEligible(iso(NOW - (NEW_ACCOUNT_WINDOW_DAYS + 1) * DAY), NOW), false)
  assert.equal(isNewAccountEligible(iso(Date.parse(PROGRAM_START_ISO) - 1000), Date.parse(PROGRAM_START_ISO) + DAY), false)
  assert.equal(isNewAccountEligible(null, NOW), false)
  assert.equal(isNewAccountEligible("not a date", NOW), false)
  assert.equal(isNewAccountEligible(iso(NOW + 5 * DAY), NOW), false) // from the future
})

test("a referral link only counts at sign-up, never for an existing account signing in", () => {
  const MIN = 60 * 1000
  // Brand-new: created and confirmed moments ago.
  assert.equal(isFreshSignup(iso(NOW - MIN), iso(NOW - MIN), NOW), true)
  // Signed up days ago, confirmed the email just now: the confirmation is the sign-up moment.
  assert.equal(isFreshSignup(iso(NOW - 2 * DAY), iso(NOW - 5 * MIN), NOW), true)
  // Existing account (made yesterday, confirmed yesterday) signing in through a friend's link.
  assert.equal(isFreshSignup(iso(NOW - DAY), iso(NOW - DAY), NOW), false)
  assert.equal(isFreshSignup(iso(NOW - 2 * SIGNUP_WINDOW_MINUTES * MIN), iso(NOW - (SIGNUP_WINDOW_MINUTES + 1) * MIN), NOW), false)
  // Older than the new-account window, or made before launch, even if confirmed now.
  assert.equal(isFreshSignup(iso(NOW - 30 * DAY), iso(NOW - MIN), NOW), false)
  assert.equal(isFreshSignup(iso(Date.parse(PROGRAM_START_ISO) - 1000), iso(Date.parse(PROGRAM_START_ISO) + 1000), Date.parse(PROGRAM_START_ISO) + 2000), false)
  // Unconfirmed, unparseable, or confirmed in the future.
  assert.equal(isFreshSignup(iso(NOW - MIN), null, NOW), false)
  assert.equal(isFreshSignup(iso(NOW - MIN), "nope", NOW), false)
  assert.equal(isFreshSignup(iso(NOW - MIN), iso(NOW + 10 * MIN), NOW), false)
})

test("the database enforces the same sign-up window as the app", () => {
  const sql = readFileSync(join(__dirname, "../supabase/migrations/50_referrals.sql"), "utf8")
  assert.match(sql, new RegExp(`interval '${SIGNUP_WINDOW_MINUTES} minutes'`))
  assert.match(sql, new RegExp(`interval '${NEW_ACCOUNT_WINDOW_DAYS} days'`))
  assert.ok(sql.includes(`timestamptz '${PROGRAM_START_ISO}'`), "program start missing from the SQL")
  assert.ok(sql.includes("'not_new_signup'"))
})

test("static rejections: alias of the referrer, same id, disposable, unparseable", () => {
  const base = { referrerId: "r", referredId: "n", referrerEmail: "sam@gmail.com", referredEmail: "friend@gmail.com" }
  assert.equal(staticRejection(base), null)
  assert.equal(staticRejection({ ...base, referredId: "r" }), "self_referral")
  assert.equal(staticRejection({ ...base, referredEmail: "s.a.m+two@gmail.com" }), "self_referral")
  assert.equal(staticRejection({ ...base, referredEmail: "f@mailinator.com" }), "disposable_email")
  assert.equal(staticRejection({ ...base, referredEmail: "garbage" }), "invalid_email")
  assert.equal(staticRejection({ ...base, referrerEmail: null }), null) // unknown referrer email cannot block a real friend
})

// ── badges named after astronomy ────────────────────────────────────────────
test("astronomy badge ladder", () => {
  assert.deepEqual(ASTRONOMY_TIERS.map(t => t.name), ["Comet", "Moon", "Planet", "Star", "Nebula", "Galaxy"])
  assert.equal(evaluateReferralBadge(0).tier, null)
  assert.equal(evaluateReferralBadge(1).tier?.name, "Comet")
  assert.equal(evaluateReferralBadge(5).tier?.name, "Moon")
  assert.equal(evaluateReferralBadge(39).tier?.name, "Planet")
  assert.equal(evaluateReferralBadge(40).tier?.name, "Star")
  assert.equal(evaluateReferralBadge(150).tier?.name, "Galaxy")
  assert.equal(evaluateReferralBadge(150).next, null)
  assert.equal(evaluateReferralBadge(2).next?.name, "Moon")
  assert.equal(evaluateReferralBadge(-3).tier, null)
})

// ── hashing ─────────────────────────────────────────────────────────────────
test("hashes are keyed: stable for one secret, different for another, never the input", () => {
  const a = makeHasher("secret-one")
  const b = makeHasher("secret-two")
  assert.equal(a("sam@gmail.com"), a("sam@gmail.com"))
  assert.notEqual(a("sam@gmail.com"), b("sam@gmail.com"))
  assert.notEqual(a("sam@gmail.com"), a("sam2@gmail.com"))
  assert.match(a("x"), /^[0-9a-f]{64}$/)
  assert.throws(() => makeHasher(""))
})

// ── the attribution flow, against an in-memory store ────────────────────────
function fakeStore(over: Partial<ReferralStore> = {}) {
  const recorded: RecordParams[] = []
  const store: ReferralStore = {
    async findReferrerByCode(code) {
      return code === "ABCD2345" ? { userId: "referrer-1", email: "ref@gmail.com" } : null
    },
    async record(p) {
      recorded.push(p)
      return { status: "rewarded", daysAwarded: 2, reason: null, friendDays: FRIEND_BONUS_DAYS }
    },
    ...over,
  }
  return { store, recorded }
}

const goodInput = {
  userId: "new-1",
  email: "friend@gmail.com",
  emailConfirmedAt: iso(NOW - 1000),
  createdAt: iso(NOW - 1000),
  metadataRef: null as string | null,
  cookieRef: "abcd2345" as string | null,
  ip: "203.0.113.9",
  userAgent: "UA",
  now: NOW,
}
const hash = makeHasher("test-secret")

test("a new confirmed account with a valid code is recorded with hashed identifiers only", async () => {
  const { store, recorded } = fakeStore()
  const out = await attributeReferral(store, hash, goodInput)
  assert.equal(out.outcome, "recorded")
  assert.equal(recorded.length, 1)
  const p = recorded[0]
  assert.equal(p.referrerId, "referrer-1")
  assert.equal(p.referredId, "new-1")
  assert.equal(p.code, "ABCD2345")
  assert.equal(p.emailHash, hash("friend@gmail.com"))
  assert.equal(p.ipHash, hash("ip:203.0.113.9"))
  assert.equal(p.precheck, null)
  assert.equal(p.ipVelocity, VELOCITY_PER_IP)
  for (const v of Object.values(p)) assert.ok(typeof v !== "string" || !v.includes("friend@gmail.com"))
})

test("signup metadata wins over a cookie (it was written when the account was created)", async () => {
  const { store, recorded } = fakeStore()
  await attributeReferral(store, hash, { ...goodInput, metadataRef: "ABCD2345", cookieRef: "ZZZZ2222" })
  assert.equal(recorded[0].code, "ABCD2345")
})

test("old accounts, unconfirmed accounts and missing codes cost no store call", async () => {
  let calls = 0
  const { store } = fakeStore({ findReferrerByCode: async () => { calls++; return null } })
  assert.equal((await attributeReferral(store, hash, { ...goodInput, createdAt: iso(NOW - 30 * DAY) })).outcome, "not_new")
  assert.equal((await attributeReferral(store, hash, { ...goodInput, emailConfirmedAt: null })).outcome, "unconfirmed")
  assert.equal((await attributeReferral(store, hash, { ...goodInput, cookieRef: null })).outcome, "no_code")
  assert.equal((await attributeReferral(store, hash, { ...goodInput, cookieRef: "bad" })).outcome, "no_code")
  // An existing account (confirmed two days ago) signing in through a referral link.
  assert.equal((await attributeReferral(store, hash, {
    ...goodInput, createdAt: iso(NOW - 2 * DAY), emailConfirmedAt: iso(NOW - 2 * DAY),
  })).outcome, "not_new")
  // ... even if it wrote the code into its own user_metadata afterwards.
  assert.equal((await attributeReferral(store, hash, {
    ...goodInput, createdAt: iso(NOW - 2 * DAY), emailConfirmedAt: iso(NOW - 2 * DAY), metadataRef: "ABCD2345",
  })).outcome, "not_new")
  assert.equal(calls, 0)
})

test("an unknown code records nothing", async () => {
  const { store, recorded } = fakeStore()
  const out = await attributeReferral(store, hash, { ...goodInput, cookieRef: "ZZZZ2222" })
  assert.equal(out.outcome, "unknown_code")
  assert.equal(recorded.length, 0)
})

test("an alias of the referrer is passed to the database as a rejection, not rewarded", async () => {
  const { store, recorded } = fakeStore()
  await attributeReferral(store, hash, { ...goodInput, email: "r.e.f+2@gmail.com" })
  // referrer is ref@gmail.com; r.e.f@gmail.com folds to ref@gmail.com
  assert.equal(recorded[0].precheck, "self_referral")
})

test("without a secret the program does nothing", async () => {
  const { store, recorded } = fakeStore()
  const out = await attributeReferral(store, null, goodInput)
  assert.equal(out.outcome, "disabled")
  assert.equal(recorded.length, 0)
})

test("a store failure never throws into sign-in", async () => {
  const { store } = fakeStore({ record: async () => { throw new Error("db down") } })
  const out = await attributeReferral(store, hash, goodInput)
  assert.equal(out.outcome, "error")
})

test("a missing IP still records, with a null ip hash (so velocity-by-IP cannot trigger)", async () => {
  const { store, recorded } = fakeStore()
  await attributeReferral(store, hash, { ...goodInput, ip: "unknown" })
  assert.equal(recorded[0].ipHash, null)
})

// ── what a referrer sees ────────────────────────────────────────────────────
import { dhakaMonthStart, summarizeReferrals, type ReferralRow } from "../src/lib/referrals/stats"
import { computeProUntil } from "../src/lib/toolLimits"

test("the month cap runs on the Dhaka calendar (UTC+6)", () => {
  // 30 Nov 2026 19:00 UTC is already 1 Dec 01:00 in Dhaka
  assert.equal(dhakaMonthStart(Date.parse("2026-11-30T19:00:00Z")), Date.parse("2026-11-30T18:00:00Z"))
  assert.equal(dhakaMonthStart(Date.parse("2026-12-10T08:00:00Z")), Date.parse("2026-11-30T18:00:00Z"))
})

test("summary counts, days and what is hidden from the referrer", () => {
  const rows: ReferralRow[] = [
    { status: "rewarded", days_awarded: 2, created_at: "2026-12-08T00:00:00Z", decided_at: "2026-12-08T00:00:00Z" },
    { status: "rewarded", days_awarded: 2, created_at: "2026-11-20T00:00:00Z", decided_at: "2026-11-20T00:00:00Z" },
    { status: "capped", days_awarded: 0, created_at: "2026-12-09T00:00:00Z", decided_at: "2026-12-09T00:00:00Z" },
    { status: "held", days_awarded: 0, created_at: "2026-12-09T05:00:00Z", decided_at: null },
    { status: "rejected", days_awarded: 0, created_at: "2026-12-09T06:00:00Z", decided_at: "2026-12-09T06:00:00Z" },
  ]
  const s = summarizeReferrals(rows, "member", NOW)
  assert.equal(s.qualified, 3)          // rewarded + capped
  assert.equal(s.daysEarned, 4)
  assert.equal(s.rewardedThisMonth, 1)
  assert.equal(s.monthlyCap, MONTHLY_CAP.member)
  assert.equal(s.underReview, 1)
  assert.equal(s.recent.length, 4)      // the rejected one is not shown at all
  assert.ok(!s.recent.some(r => r.label.toLowerCase().includes("reject")))
  assert.ok(s.recent.every(r => !("reason" in r)))
})

test("computeProUntil accepts the new pack lengths and refuses nonsense", () => {
  assert.equal(computeProUntil(null, 7, NOW), new Date(NOW + 7 * DAY).toISOString())
  assert.equal(computeProUntil(new Date(NOW + 10 * DAY).toISOString(), 2, NOW), new Date(NOW + 12 * DAY).toISOString())
  assert.throws(() => computeProUntil(null, 0, NOW))
  assert.throws(() => computeProUntil(null, -1, NOW))
  assert.throws(() => computeProUntil(null, 1.5, NOW))
})

test("only uncommon mail domains are remembered for burst detection", () => {
  assert.equal(uncommonDomain("a@gmail.com"), null)
  assert.equal(uncommonDomain("a@Outlook.com"), null)
  assert.equal(uncommonDomain("a@mydomain.xyz"), "mydomain.xyz")
  assert.equal(uncommonDomain("nope"), null)
})

test("the domain, not the address, goes to the database for an uncommon provider", async () => {
  const { store, recorded } = fakeStore()
  await attributeReferral(store, hash, { ...goodInput, email: "Kid.One@Catchall.xyz" })
  assert.equal(recorded[0].emailDomain, "catchall.xyz")
  const { store: s2, recorded: r2 } = fakeStore()
  await attributeReferral(s2, hash, goodInput) // friend@gmail.com
  assert.equal(r2[0].emailDomain, null)
})

test("referrer-visible dates are whole days", () => {
  const s = summarizeReferrals(
    [{ status: "rewarded", days_awarded: 2, created_at: "2026-12-08T13:45:12Z", decided_at: "2026-12-08T13:45:12Z" }],
    "member", NOW)
  assert.equal(s.recent[0].at, "2026-12-08")
})

// ── migration 52: two-sided reward and late claims ──────────────────────────
test("the friend's bonus is 3 days, the same number as the SQL function", () => {
  assert.equal(FRIEND_BONUS_DAYS, 3)
  const sql = readFileSync(join(__dirname, "../supabase/migrations/52_referral_friend_bonus_and_claims.sql"), "utf8")
  assert.match(sql, new RegExp(String.raw`referral_friend_days\(\)\s+returns integer[\s\S]*?select ${FRIEND_BONUS_DAYS} `))
  assert.match(sql, /v_ceiling_days constant int := 180;/)
})

test("code priority: sign-up metadata, then the code given on purpose, then the link cookie", () => {
  assert.equal(chooseReferralCode({ metadataRef: "abcd2345", explicitRef: "EFGH6789", cookieRef: "JKLM2345" }), "ABCD2345")
  assert.equal(chooseReferralCode({ metadataRef: null, explicitRef: "efgh6789", cookieRef: "JKLM2345" }), "EFGH6789")
  assert.equal(chooseReferralCode({ metadataRef: "bad", explicitRef: "nope", cookieRef: "jklm2345" }), "JKLM2345")
  assert.equal(chooseReferralCode({ metadataRef: null, explicitRef: null, cookieRef: null }), null)
})

test("the Google callback's ?ref is used when there is no sign-up metadata", async () => {
  const { store, recorded } = fakeStore()
  const out = await attributeReferral(store, hash, { ...goodInput, cookieRef: null, explicitRef: "abcd2345" })
  assert.equal(out.outcome, "recorded")
  assert.equal(recorded[0].code, "ABCD2345")
  assert.equal(recorded[0].lateClaim, false)
})

test("a late claim skips the 60-minute window but keeps the 7-day and launch limits", async () => {
  const twoDays = { ...goodInput, cookieRef: null, explicitRef: "ABCD2345", createdAt: iso(NOW - 2 * DAY), emailConfirmedAt: iso(NOW - 2 * DAY) }
  const { store, recorded } = fakeStore()
  assert.equal((await attributeReferral(store, hash, twoDays)).outcome, "not_new")
  const late = await attributeReferral(store, hash, { ...twoDays, lateClaim: true })
  assert.equal(late.outcome, "recorded")
  assert.equal(recorded.length, 1)
  assert.equal(recorded[0].lateClaim, true)
  assert.equal((await attributeReferral(store, hash, { ...twoDays, lateClaim: true, createdAt: iso(NOW - 8 * DAY) })).outcome, "not_new")
  assert.equal((await attributeReferral(store, hash, { ...twoDays, lateClaim: true, createdAt: "2026-12-01T00:00:00Z" })).outcome, "not_new")
  assert.equal((await attributeReferral(store, hash, { ...twoDays, lateClaim: true, emailConfirmedAt: null })).outcome, "unconfirmed")
})

test("the friend's bonus days come back from the store", async () => {
  const { store } = fakeStore()
  const out = await attributeReferral(store, hash, goodInput)
  assert.ok(out.outcome === "recorded" && out.friendDays === FRIEND_BONUS_DAYS)
})

test("claim replies: success names the bonus, refusals say what the student can fix", () => {
  const ok = claimReply({ outcome: "recorded", status: "rewarded", daysAwarded: 3, reason: null, friendDays: 3 }, 3)
  assert.equal(ok.ok, true)
  assert.match(ok.message, /3 extra days/)
  const held = claimReply({ outcome: "recorded", status: "held", daysAwarded: 0, reason: "velocity_network", friendDays: 0 }, 3)
  assert.equal(held.ok, true)
  assert.doesNotMatch(held.message, /velocity|network/)
  assert.match(claimReply({ outcome: "recorded", status: "rejected", daysAwarded: 0, reason: "self_referral", friendDays: 0 }, 3).message, /your own code/)
  const odd = claimReply({ outcome: "recorded", status: "rejected", daysAwarded: 0, reason: "disposable_email", friendDays: 0 }, 3)
  assert.equal(odd.ok, false)
  assert.doesNotMatch(odd.message, /disposable/)
  assert.equal(claimReply({ outcome: "unknown_code" }, 3).status, 404)
  assert.equal(claimReply({ outcome: "not_new" }, 3).status, 422)
  assert.equal(claimReply({ outcome: "disabled" }, 3).status, 202)
  assert.equal(claimReply({ outcome: "error" }, 3).status, 503)
})
