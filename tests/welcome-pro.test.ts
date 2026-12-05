import { test } from "node:test"
import assert from "node:assert/strict"
import { WELCOME_PRO_DAYS, welcomeProUntil } from "../src/lib/welcomePro"

const NOW = Date.parse("2026-12-04T08:00:00Z")
const DAY = 24 * 60 * 60 * 1000

test("the welcome pack is 7 days", () => {
  assert.equal(WELCOME_PRO_DAYS, 7)
})

test("a student who never had Pro gets 7 days from now", () => {
  assert.equal(welcomeProUntil({ role: "student", pro_until: null }, NOW), new Date(NOW + 7 * DAY).toISOString())
  assert.equal(welcomeProUntil({ role: null, pro_until: null }, NOW), new Date(NOW + 7 * DAY).toISOString())
})

test("anyone who has ever had Pro gets nothing, active or expired", () => {
  assert.equal(welcomeProUntil({ role: "student", pro_until: new Date(NOW + 3 * DAY).toISOString() }, NOW), null)
  assert.equal(welcomeProUntil({ role: "student", pro_until: new Date(NOW - 3 * DAY).toISOString() }, NOW), null)
})

test("teachers and admins get nothing (they have no limit anyway)", () => {
  assert.equal(welcomeProUntil({ role: "teacher", pro_until: null }, NOW), null)
  assert.equal(welcomeProUntil({ role: "admin", pro_until: null }, NOW), null)
})

test("a missing profile gets nothing", () => {
  assert.equal(welcomeProUntil(null, NOW), null)
})
