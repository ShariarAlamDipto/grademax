/**
 * Flashcard progress kept in the browser (localStorage), one record per subject.
 * Storage is untrusted, so everything is validated on the way back in. When the
 * visitor is signed in, progressSync.ts mirrors it to Supabase (migration 48).
 */
import { review, type CardProgress, type ReviewScore } from "./scheduler"

export interface DayTotals {
  reviews: number
  points: number
}

export interface ProgressStore {
  cards: Record<string, CardProgress>
  /** Keyed by local date, YYYY-MM-DD. */
  days: Record<string, DayTotals>
}

export const EMPTY_PROGRESS: ProgressStore = { cards: {}, days: {} }

/** Signed-out progress has one key per subject; each account gets its own, so a shared device never mixes them. */
export function storageKey(code: string, userId?: string | null): string {
  return userId ? `gm:flashcards:${code}:v1:${userId}` : `gm:flashcards:${code}:v1`
}

export function localDay(now: Date): string {
  const y = now.getFullYear()
  const m = String(now.getMonth() + 1).padStart(2, "0")
  const d = String(now.getDate()).padStart(2, "0")
  return `${y}-${m}-${d}`
}

const NUMBER_FIELDS = ["stability", "difficulty", "elapsedDays", "scheduledDays", "learningSteps",
  "reps", "lapses", "state", "lastScore", "bestScore"] as const

export function isCardProgress(value: unknown): value is CardProgress {
  if (typeof value !== "object" || value === null) return false
  const v = value as Record<string, unknown>
  if (typeof v.due !== "string" || Number.isNaN(Date.parse(v.due))) return false
  if (typeof v.updatedAt !== "string" || Number.isNaN(Date.parse(v.updatedAt))) return false
  if (v.lastReview !== null && typeof v.lastReview !== "string") return false
  if (!NUMBER_FIELDS.every(f => typeof v[f] === "number" && Number.isFinite(v[f] as number))) return false
  // Same limits as the flashcard_progress table (migration 48), so one bad record cannot fail a sync batch.
  const scores = [0, 0.5, 1]
  return scores.includes(v.lastScore as number) && scores.includes(v.bestScore as number)
    && Number.isInteger(v.reps) && (v.reps as number) >= 0
    && Number.isInteger(v.lapses) && (v.lapses as number) >= 0
    && Number.isInteger(v.state) && (v.state as number) >= 0 && (v.state as number) <= 3
}

/** Card ids the account table accepts (3–80 characters). */
export function isCardId(id: string): boolean {
  return id.length >= 3 && id.length <= 80
}

function isDayTotals(value: unknown): value is DayTotals {
  if (typeof value !== "object" || value === null) return false
  const v = value as Record<string, unknown>
  return typeof v.reviews === "number" && typeof v.points === "number"
}

export function parseProgress(raw: string | null): ProgressStore {
  if (!raw) return EMPTY_PROGRESS
  let data: unknown
  try {
    data = JSON.parse(raw)
  } catch {
    return EMPTY_PROGRESS
  }
  if (typeof data !== "object" || data === null) return EMPTY_PROGRESS
  const d = data as Record<string, unknown>
  const cards: Record<string, CardProgress> = {}
  if (typeof d.cards === "object" && d.cards !== null) {
    for (const [id, p] of Object.entries(d.cards)) if (isCardProgress(p)) cards[id] = p
  }
  const days: Record<string, DayTotals> = {}
  if (typeof d.days === "object" && d.days !== null) {
    for (const [day, t] of Object.entries(d.days)) {
      if (/^\d{4}-\d{2}-\d{2}$/.test(day) && isDayTotals(t)) days[day] = t
    }
  }
  return { cards, days }
}

/** The store after one review (a new object; `store` is unchanged). */
export function recordReview(store: ProgressStore, cardId: string, score: ReviewScore, now: Date): ProgressStore {
  const day = localDay(now)
  const today = store.days[day] ?? { reviews: 0, points: 0 }
  return {
    cards: { ...store.cards, [cardId]: review(store.cards[cardId], score, now) },
    days: { ...store.days, [day]: { reviews: today.reviews + 1, points: today.points + score } },
  }
}

/** Merge two copies (this device and the account): the newer record per card wins. */
export function mergeProgress(a: ProgressStore, b: ProgressStore): ProgressStore {
  const cards = { ...a.cards }
  for (const [id, p] of Object.entries(b.cards)) {
    const mine = cards[id]
    if (!mine || Date.parse(p.updatedAt) > Date.parse(mine.updatedAt)) cards[id] = p
  }
  const days = { ...a.days }
  for (const [day, t] of Object.entries(b.days)) {
    const mine = days[day]
    days[day] = !mine || t.reviews > mine.reviews ? t : mine
  }
  return { cards, days }
}

/** Consecutive days with at least one review, ending today (or yesterday if today has none yet). */
export function streak(days: Record<string, DayTotals>, now: Date): number {
  const cursor = new Date(now)
  if (!days[localDay(cursor)]?.reviews) cursor.setDate(cursor.getDate() - 1)
  let count = 0
  while (days[localDay(cursor)]?.reviews) {
    count += 1
    cursor.setDate(cursor.getDate() - 1)
  }
  return count
}
