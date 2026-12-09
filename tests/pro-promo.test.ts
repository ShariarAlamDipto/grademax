import { test } from "node:test"
import assert from "node:assert/strict"
import { proPromo } from "../src/lib/referrals/promo"
import { REFERRAL_DAYS } from "../src/lib/referrals/constants"
import { WELCOME_PRO_DAYS } from "../src/lib/welcomePro"

const NOW = Date.parse("2026-12-10T08:00:00Z")
const DAY = 24 * 60 * 60 * 1000
const base = { authLoading: false, limitLoaded: true, signedIn: true, isTeacher: false, isAdmin: false, limit: 15 as number | null, proUntil: null as string | null, now: NOW }

test("nothing is shown until sign-in state and the limit are known (no flash of the wrong message)", () => {
  assert.equal(proPromo({ ...base, authLoading: true }), null)
  assert.equal(proPromo({ ...base, limitLoaded: false }), null)
})

test("signed-out visitors are told Pro is free: the welcome pack and referral days", () => {
  const p = proPromo({ ...base, signedIn: false, limitLoaded: false })
  assert.equal(p?.kind, "visitor")
  assert.equal(p?.welcomeDays, WELCOME_PRO_DAYS)
  assert.equal(p?.referralDays, REFERRAL_DAYS.member)
})

test("a student on the question limit is told to refer a friend", () => {
  const p = proPromo(base)
  assert.equal(p?.kind, "limited")
  assert.equal(p?.referralDays, REFERRAL_DAYS.member)
})

test("a Pro student sees the days left and how to add more", () => {
  const p = proPromo({ ...base, limit: null, proUntil: new Date(NOW + 5 * DAY - 1000).toISOString() })
  assert.equal(p?.kind, "pro")
  assert.equal(p?.daysLeft, 5)
})

test("teachers and admins never see the promotion", () => {
  assert.equal(proPromo({ ...base, isTeacher: true, limit: null }), null)
  assert.equal(proPromo({ ...base, isAdmin: true, isTeacher: true, limit: null }), null)
})

test("unlimited with no pack (for example the super admin) shows nothing", () => {
  assert.equal(proPromo({ ...base, limit: null, proUntil: null }), null)
})
