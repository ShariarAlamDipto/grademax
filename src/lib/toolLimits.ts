// Most questions a normal student may put in one worksheet or test. Admins,
// teachers and students with an active Pro Student Pack have no limit. The API
// routes enforce it (see questionLimit.ts); the UI only mirrors it.
export const MAX_QUESTIONS_PER_PAPER = 15

// Even "unlimited" users get a ceiling, so one request can never select or
// save thousands of questions. The worksheet generator's input uses it too.
export const MAX_UNLIMITED_QUESTIONS = 500

// The Pro Student Pack lengths an admin can grant. A grant runs from now, or
// from the current expiry while a pack is still active (so packs stack).
export const PRO_PACK_DAY_OPTIONS = [15, 30] as const
export type ProPackDays = (typeof PRO_PACK_DAY_OPTIONS)[number]
export const PRO_PACK_DAYS: ProPackDays = 30

const DAY_MS = 24 * 60 * 60 * 1000

export function isProPackDays(value: unknown): value is ProPackDays {
  return typeof value === "number" && (PRO_PACK_DAY_OPTIONS as readonly number[]).includes(value)
}

// The new pro_until for a grant of `days`, stacking onto an active pack. Admin
// packs are 15 or 30 days; the welcome pack (7) and referral rewards (2-3) use
// other whole-day lengths, so any positive whole number of days is accepted.
export function computeProUntil(current: string | null | undefined, days: number, now: number = Date.now()): string {
  if (!Number.isInteger(days) || days <= 0) throw new Error(`computeProUntil: invalid day count ${days}`)
  const existing = current ? Date.parse(current) : NaN
  const start = Number.isNaN(existing) || existing < now ? now : existing
  return new Date(start + days * DAY_MS).toISOString()
}

// Whole days left on a pack (rounded up), 0 once it has ended.
export function proDaysLeft(proUntil: string | null | undefined, now: number = Date.now()): number {
  if (!isProActive(proUntil, now)) return 0
  return Math.ceil((Date.parse(proUntil as string) - now) / DAY_MS)
}

// null means no limit.
export type QuestionLimit = number | null

export interface LimitSubject {
  role?: string | null
  proUntil?: string | null
  superAdmin?: boolean
}

export function isProActive(proUntil: string | null | undefined, now: number = Date.now()): boolean {
  if (!proUntil) return false
  const until = Date.parse(proUntil)
  return !Number.isNaN(until) && until > now
}

export function questionLimitFor(subject: LimitSubject, now: number = Date.now()): QuestionLimit {
  if (subject.superAdmin) return null
  if (subject.role === "admin" || subject.role === "teacher") return null
  if (isProActive(subject.proUntil, now)) return null
  return MAX_QUESTIONS_PER_PAPER
}

export function exceedsLimit(count: number, limit: QuestionLimit): boolean {
  return limit !== null && count > limit
}

export function limitMessage(limit: number): string {
  return `Your account can include up to ${limit} questions per paper. Refer a friend to get Pro access: every friend who signs up with a new email through your link gives you free Pro days with no limit.`
}
