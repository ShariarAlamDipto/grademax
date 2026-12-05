import { MONTHLY_CAP, type ReferralTier } from "./constants"

const HOUR_MS = 60 * 60 * 1000
const DHAKA_OFFSET_MS = 6 * HOUR_MS // Bangladesh has no daylight saving

/** Start of the current calendar month in Dhaka, as a UTC timestamp. */
export function dhakaMonthStart(now: number): number {
  const local = new Date(now + DHAKA_OFFSET_MS)
  return Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), 1) - DHAKA_OFFSET_MS
}

export interface ReferralRow {
  status: string
  days_awarded: number
  created_at: string
  decided_at: string | null
}

export interface RecentReferral {
  /** "Friend 1" ... newest first. A name or email is never shown. */
  label: string
  status: "rewarded" | "capped" | "review" | "reversed"
  statusLabel: string
  days: number
  /** YYYY-MM-DD */
  at: string
}

export interface ReferralSummary {
  /** Valid signups: rewarded, or valid but over a cap. Drives the astronomy badge. */
  qualified: number
  daysEarned: number
  rewardedThisMonth: number
  monthlyCap: number
  underReview: number
  recent: RecentReferral[]
}

const LABELS: Record<RecentReferral["status"], string> = {
  rewarded: "Rewarded",
  capped: "Counted (monthly limit reached)",
  review: "Under review",
  reversed: "Reversed",
}

/**
 * What the referrer may see. Rejected referrals are left out entirely, and no
 * reason is ever shown, so the checks cannot be probed from the dashboard.
 */
export function summarizeReferrals(rows: readonly ReferralRow[], tier: ReferralTier, now: number): ReferralSummary {
  const monthStart = dhakaMonthStart(now)
  let qualified = 0
  let daysEarned = 0
  let rewardedThisMonth = 0
  let underReview = 0
  const visible: Array<{ at: string; status: RecentReferral["status"]; days: number }> = []

  for (const row of rows) {
    if (row.status === "rewarded") {
      qualified++
      daysEarned += row.days_awarded
      if (row.decided_at && Date.parse(row.decided_at) >= monthStart) rewardedThisMonth++
      visible.push({ at: row.created_at, status: "rewarded", days: row.days_awarded })
    } else if (row.status === "capped") {
      qualified++
      visible.push({ at: row.created_at, status: "capped", days: 0 })
    } else if (row.status === "held") {
      underReview++
      visible.push({ at: row.created_at, status: "review", days: 0 })
    } else if (row.status === "voided") {
      visible.push({ at: row.created_at, status: "reversed", days: 0 })
    }
  }

  visible.sort((a, b) => Date.parse(b.at) - Date.parse(a.at))
  const total = visible.length
  const recent = visible.slice(0, 20).map((v, i) => ({
    label: `Friend ${total - i}`,
    status: v.status,
    statusLabel: LABELS[v.status],
    days: v.days,
    at: v.at.slice(0, 10), // day only: no minute-level matching of entries to people
  }))

  return { qualified, daysEarned, rewardedThisMonth, monthlyCap: MONTHLY_CAP[tier], underReview, recent }
}
