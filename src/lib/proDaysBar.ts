import { MAX_DAYS_AHEAD } from "./referrals/constants"
import { proDaysLeft } from "./toolLimits"

// What the dashboard's "Pro days left" bar shows. The bar is measured against
// the most Pro time anyone can hold (MAX_DAYS_AHEAD), so it fills as days are
// earned and drains one step a day.

export type ProDaysBar =
  | { kind: "unlimited" }
  | { kind: "none" }
  | { kind: "pro"; daysLeft: number; maxDays: number; percent: number; low: boolean; endsOn: string }

const LOW_DAYS = 3

export function proDaysBar(
  input: { role?: string | null; proUntil?: string | null; superAdmin?: boolean },
  now: number = Date.now(),
): ProDaysBar {
  if (input.superAdmin || input.role === "admin" || input.role === "teacher") return { kind: "unlimited" }
  const daysLeft = proDaysLeft(input.proUntil, now)
  if (daysLeft <= 0) return { kind: "none" }
  const percent = Math.min(100, Math.max(2, Math.round((daysLeft / MAX_DAYS_AHEAD) * 100)))
  return {
    kind: "pro",
    daysLeft,
    maxDays: MAX_DAYS_AHEAD,
    percent,
    low: daysLeft <= LOW_DAYS,
    // Day only, in Bangladesh time (most students), e.g. "12 Jan 2027".
    endsOn: new Date(Date.parse(input.proUntil as string)).toLocaleDateString("en-GB", {
      day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Dhaka",
    }),
  }
}
