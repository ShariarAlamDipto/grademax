import { test } from "node:test"
import assert from "node:assert/strict"
import { proDaysBar } from "../src/lib/proDaysBar"

const NOW = Date.parse("2026-12-10T08:00:00Z")
const DAY = 24 * 60 * 60 * 1000
const until = (days: number) => new Date(NOW + days * DAY).toISOString()

test("admins, teachers and the super admin are unlimited", () => {
  assert.deepEqual(proDaysBar({ role: "admin", proUntil: null }, NOW), { kind: "unlimited" })
  assert.deepEqual(proDaysBar({ role: "teacher", proUntil: until(5) }, NOW), { kind: "unlimited" })
  assert.deepEqual(proDaysBar({ role: "student", superAdmin: true }, NOW), { kind: "unlimited" })
})

test("no pack, an expired pack or a broken date shows an empty bar", () => {
  for (const proUntil of [null, undefined, until(-1), "not a date", ""]) {
    assert.deepEqual(proDaysBar({ role: "student", proUntil }, NOW), { kind: "none" })
  }
})

test("days left round up, and the bar is measured against 180 days", () => {
  const seven = proDaysBar({ role: "student", proUntil: until(7) }, NOW)
  assert.equal(seven.kind, "pro")
  if (seven.kind !== "pro") return
  assert.equal(seven.daysLeft, 7)
  assert.equal(seven.maxDays, 180)
  assert.equal(seven.percent, 4)
  assert.equal(seven.low, false)

  const half = proDaysBar({ role: "student", proUntil: until(90) }, NOW)
  assert.equal(half.kind === "pro" && half.percent, 50)

  const partial = proDaysBar({ role: "student", proUntil: until(2.2) }, NOW)
  assert.equal(partial.kind === "pro" && partial.daysLeft, 3)
})

test("the last 3 days are flagged low, and a tiny remainder is still visible", () => {
  const oneHour = proDaysBar({ role: "student", proUntil: new Date(NOW + 3600_000).toISOString() }, NOW)
  assert.equal(oneHour.kind, "pro")
  if (oneHour.kind !== "pro") return
  assert.equal(oneHour.daysLeft, 1)
  assert.equal(oneHour.low, true)
  assert.equal(oneHour.percent, 2)
  const four = proDaysBar({ role: "student", proUntil: until(4) }, NOW)
  assert.equal(four.kind === "pro" && four.low, false)
})

test("more than 180 days (an old admin grant) fills the bar but never overflows it", () => {
  const big = proDaysBar({ role: "student", proUntil: until(400) }, NOW)
  assert.equal(big.kind === "pro" && big.percent, 100)
  assert.equal(big.kind === "pro" && big.daysLeft, 400)
})

test("the end date is shown as a day in Bangladesh time", () => {
  // 19:00 UTC on 31 Dec is already 1 Jan in Dhaka.
  const bar = proDaysBar({ role: "student", proUntil: "2026-12-31T19:00:00Z" }, NOW)
  assert.equal(bar.kind === "pro" && bar.endsOn, "1 Jan 2027")
})
