"use client"
/**
 * Mirror flashcard progress to the signed-in student's account (migration 48).
 * The browser copy (progressStore.ts) is always the working copy; the account copy lets
 * progress follow the student between devices. If the tables are not there yet, sync
 * reports "unavailable" once and the page keeps working on this device only.
 */
import { supabase } from "@/lib/supabaseClient"
import type { CardProgress, ReviewScore } from "./scheduler"
import { isCardId, isCardProgress, type DayTotals, type ProgressStore } from "./progressStore"

export type SyncStatus = "off" | "syncing" | "synced" | "unavailable" | "error"

/** Codes PostgREST / Postgres return when a table or function does not exist (migration not applied). */
const MISSING = new Set(["42P01", "42883", "PGRST205", "PGRST202"])
const PAGE = 1000
const BATCH = 500

interface ProgressRow {
  card_id: string
  due_at: string
  last_score: number
  best_score: number
  reps: number
  lapses: number
  fsrs: Record<string, unknown>
  updated_at: string
}

function toRow(code: string, cardId: string, p: CardProgress) {
  return {
    subject_code: code,
    card_id: cardId,
    due_at: p.due,
    last_score: p.lastScore,
    best_score: p.bestScore,
    reps: p.reps,
    lapses: p.lapses,
    fsrs: {
      stability: p.stability, difficulty: p.difficulty, elapsedDays: p.elapsedDays,
      scheduledDays: p.scheduledDays, learningSteps: p.learningSteps, state: p.state, lastReview: p.lastReview,
    },
    updated_at: p.updatedAt,
  }
}

function fromRow(row: ProgressRow): CardProgress | null {
  const candidate = {
    ...row.fsrs,
    due: row.due_at,
    lastScore: row.last_score,
    bestScore: row.best_score,
    reps: row.reps,
    lapses: row.lapses,
    updatedAt: row.updated_at,
  }
  return isCardProgress(candidate) ? candidate : null
}

function statusFor(error: { code?: string } | null): SyncStatus | null {
  if (!error) return null
  return MISSING.has(error.code ?? "") ? "unavailable" : "error"
}

/** Every row of a query, a page at a time (PostgREST caps each response). */
async function fetchAll<T>(
  page: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { code?: string } | null }>,
): Promise<{ rows: T[]; status: SyncStatus | null }> {
  const rows: T[] = []
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await page(from, from + PAGE - 1)
    const failed = statusFor(error)
    if (failed) return { rows, status: failed }
    rows.push(...(data ?? []))
    if (!data || data.length < PAGE) return { rows, status: null }
  }
}

/** The account's copy of one subject's progress, or a status explaining why there is none. */
export async function fetchRemote(code: string): Promise<{ store: ProgressStore | null; status: SyncStatus }> {
  const [cards, days] = await Promise.all([
    fetchAll<ProgressRow>((from, to) => supabase.from("flashcard_progress")
      .select("card_id,due_at,last_score,best_score,reps,lapses,fsrs,updated_at")
      .eq("subject_code", code).order("card_id").range(from, to)),
    fetchAll<{ day: string; reviews: number; points: number }>((from, to) => supabase.from("flashcard_daily")
      .select("day,reviews,points").eq("subject_code", code).order("day").range(from, to)),
  ])
  const failed = cards.status ?? days.status
  if (failed) return { store: null, status: failed }
  const store: ProgressStore = { cards: {}, days: {} }
  for (const row of cards.rows) {
    const p = fromRow(row)
    if (p) store.cards[row.card_id] = p
  }
  for (const row of days.rows) store.days[row.day] = { reviews: row.reviews, points: row.points }
  return { store, status: "synced" }
}

/** Upsert card records to the account (invalid ids are skipped, not sent). */
export async function pushCards(code: string, cards: Record<string, CardProgress>): Promise<SyncStatus> {
  const rows = Object.entries(cards).filter(([id]) => isCardId(id)).map(([id, p]) => toRow(code, id, p))
  for (let i = 0; i < rows.length; i += BATCH) {
    const { error } = await supabase.from("flashcard_progress")
      .upsert(rows.slice(i, i + BATCH), { onConflict: "user_id,card_id" })
    const failed = statusFor(error)
    if (failed) return failed
  }
  return "synced"
}

/** Days studied on this device before signing in: added only where the account has no row yet. */
export async function pushNewDays(code: string, days: Record<string, DayTotals>): Promise<SyncStatus> {
  const rows = Object.entries(days).map(([day, t]) => ({ subject_code: code, day, reviews: t.reviews, points: t.points }))
  if (!rows.length) return "synced"
  const { error } = await supabase.from("flashcard_daily")
    .upsert(rows, { onConflict: "user_id,subject_code,day", ignoreDuplicates: true })
  return statusFor(error) ?? "synced"
}

/** One review on today's account total, added atomically by the database. */
export async function logReview(code: string, day: string, score: ReviewScore): Promise<SyncStatus> {
  const { error } = await supabase.rpc("flashcard_log_review", { p_subject_code: code, p_day: day, p_points: score })
  return statusFor(error) ?? "synced"
}
