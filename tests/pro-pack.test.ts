import { test } from "node:test"
import assert from "node:assert/strict"
import {
  MAX_QUESTIONS_PER_PAPER,
  MAX_UNLIMITED_QUESTIONS,
  PRO_PACK_DAY_OPTIONS,
  computeProUntil,
  exceedsLimit,
  isProActive,
  isProPackDays,
  proDaysLeft,
  questionLimitFor,
} from "../src/lib/toolLimits"
import { shouldCelebratePro } from "../src/lib/proCelebration"

const NOW = Date.parse("2026-11-29T12:00:00Z")
const DAY = 24 * 60 * 60 * 1000
const iso = (ms: number) => new Date(ms).toISOString()

// Deterministic PRNG so the stress runs are reproducible.
function rng(seed: number): () => number {
  let s = seed >>> 0
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0
    return s / 2 ** 32
  }
}

test("only 15 and 30 day packs can be granted", () => {
  assert.deepEqual([...PRO_PACK_DAY_OPTIONS], [15, 30])
  for (const ok of [15, 30]) assert.equal(isProPackDays(ok), true)
  for (const bad of [0, -15, 1, 14, 16, 29, 31, 60, 365, 15.5, NaN, Infinity, "15", "30", null, undefined, {}, [15]]) {
    assert.equal(isProPackDays(bad), false, `accepted ${String(bad)}`)
  }
})

test("a 15-day and a 30-day grant from nothing run exactly that long", () => {
  assert.equal(computeProUntil(null, 15, NOW), iso(NOW + 15 * DAY))
  assert.equal(computeProUntil(null, 30, NOW), iso(NOW + 30 * DAY))
  assert.equal(proDaysLeft(computeProUntil(null, 15, NOW), NOW), 15)
  assert.equal(proDaysLeft(computeProUntil(null, 30, NOW), NOW), 30)
})

test("an expired or malformed pack restarts from now, an active one stacks", () => {
  assert.equal(computeProUntil(iso(NOW - 5 * DAY), 15, NOW), iso(NOW + 15 * DAY))
  assert.equal(computeProUntil("garbage", 30, NOW), iso(NOW + 30 * DAY))
  assert.equal(computeProUntil(iso(NOW + 10 * DAY), 15, NOW), iso(NOW + 25 * DAY))
  assert.equal(computeProUntil(iso(NOW + 10 * DAY), 30, NOW), iso(NOW + 40 * DAY))
})

test("stress: 10,000 random grant/revoke/time sequences keep the pack consistent", () => {
  const rand = rng(42)
  for (let run = 0; run < 10_000; run++) {
    let now = NOW
    let proUntil: string | null = null
    let expected = 0 // expected expiry in ms, 0 = none
    for (let step = 0; step < 20; step++) {
      const r = rand()
      if (r < 0.45) {
        const days = PRO_PACK_DAY_OPTIONS[Math.floor(rand() * PRO_PACK_DAY_OPTIONS.length)]
        proUntil = computeProUntil(proUntil, days, now)
        expected = Math.max(expected, now) + days * DAY
      } else if (r < 0.55) {
        proUntil = null
        expected = 0
      } else {
        now += Math.floor(rand() * 40 * DAY)
      }
      assert.equal(proUntil === null ? 0 : Date.parse(proUntil), expected)
      const active = expected > now
      assert.equal(isProActive(proUntil, now), active)
      assert.equal(questionLimitFor({ role: "student", proUntil }, now), active ? null : MAX_QUESTIONS_PER_PAPER)
      const left = proDaysLeft(proUntil, now)
      assert.ok(active ? left >= 1 : left === 0)
    }
  }
})

test("the pack ends exactly at pro_until (no off-by-one)", () => {
  const until = computeProUntil(null, 15, NOW)
  const end = Date.parse(until)
  assert.equal(isProActive(until, end - 1), true)
  assert.equal(isProActive(until, end), false)
  assert.equal(questionLimitFor({ role: "student", proUntil: until }, end - 1), null)
  assert.equal(questionLimitFor({ role: "student", proUntil: until }, end), MAX_QUESTIONS_PER_PAPER)
  assert.equal(proDaysLeft(until, end - 1), 1)
  assert.equal(proDaysLeft(until, end), 0)
})

test("roles beat Pro: admin/teacher unlimited, expired Pro student capped", () => {
  const expired = iso(NOW - DAY)
  assert.equal(questionLimitFor({ role: "admin", proUntil: expired }, NOW), null)
  assert.equal(questionLimitFor({ role: "teacher", proUntil: null }, NOW), null)
  assert.equal(questionLimitFor({ role: "student", proUntil: expired }, NOW), MAX_QUESTIONS_PER_PAPER)
  // Unknown or hostile roles are treated as students.
  for (const role of ["", "Admin", "ADMIN", "pro", "superadmin", null, undefined]) {
    assert.equal(questionLimitFor({ role, proUntil: null }, NOW), MAX_QUESTIONS_PER_PAPER, String(role))
  }
})

test("exceedsLimit across every count up to the unlimited ceiling", () => {
  for (let n = 0; n <= MAX_UNLIMITED_QUESTIONS; n++) {
    assert.equal(exceedsLimit(n, MAX_QUESTIONS_PER_PAPER), n > MAX_QUESTIONS_PER_PAPER)
    assert.equal(exceedsLimit(n, null), false)
  }
})

test("celebration fires once per new expiry, never when inactive", () => {
  const first = computeProUntil(null, 15, NOW)
  assert.equal(shouldCelebratePro(first, null, NOW), true)
  assert.equal(shouldCelebratePro(first, first, NOW), false) // already seen
  const extended = computeProUntil(first, 30, NOW)
  assert.equal(shouldCelebratePro(extended, first, NOW), true) // extension celebrates again
  assert.equal(shouldCelebratePro(null, null, NOW), false) // revoked
  assert.equal(shouldCelebratePro(iso(NOW - 1), null, NOW), false) // expired
  assert.equal(shouldCelebratePro("nonsense", null, NOW), false)
  assert.equal(shouldCelebratePro(12345, null, NOW), false)
  assert.equal(shouldCelebratePro(undefined, null, NOW), false)
})

test("stress: celebration count equals the number of grants seen while active", () => {
  const rand = rng(7)
  for (let run = 0; run < 2_000; run++) {
    let now = NOW
    let proUntil: string | null = null
    let seen: string | null = null
    let celebrations = 0
    let pendingGrant = false
    let expected = 0
    for (let step = 0; step < 30; step++) {
      // Real time always moves on between admin actions; without this a
      // revoke + identical re-grant in the same millisecond reuses the old date.
      now += 1
      const r = rand()
      if (r < 0.3) {
        proUntil = computeProUntil(proUntil, rand() < 0.5 ? 15 : 30, now)
        pendingGrant = true
      } else if (r < 0.4) {
        proUntil = null
        pendingGrant = false
      } else if (r < 0.7) {
        now += Math.floor(rand() * 20 * DAY)
      } else {
        // The student visits the site.
        if (pendingGrant && isProActive(proUntil, now)) expected++
        pendingGrant = false
        if (shouldCelebratePro(proUntil, seen, now)) {
          celebrations++
          seen = proUntil
        }
      }
    }
    assert.equal(celebrations, expected)
  }
})
