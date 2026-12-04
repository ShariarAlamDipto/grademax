/**
 * Spaced repetition for flashcards, on ts-fsrs (the FSRS algorithm Anki uses).
 *
 * A review is a self-rating: Missed = 0, Partly = 0.5, Got it = 1. It maps to an FSRS
 * rating (Again / Hard / Good) and the score is kept for mastery. The typed-answer checker
 * planned for later will produce the same 0–1 score, so nothing here changes when it lands.
 */
import { createEmptyCard, fsrs, generatorParameters, Rating, type Card, type Grade } from "ts-fsrs"

export type ReviewScore = 0 | 0.5 | 1

export const SCORE_LABELS: Record<ReviewScore, string> = { 0: "Missed", 0.5: "Partly", 1: "Got it" }

/** FSRS state plus our scores, with dates as ISO strings so it stores as JSON. */
export interface CardProgress {
  due: string
  stability: number
  difficulty: number
  elapsedDays: number
  scheduledDays: number
  learningSteps: number
  reps: number
  lapses: number
  state: number
  lastReview: string | null
  lastScore: number
  bestScore: number
  updatedAt: string
}

const scheduler = fsrs(generatorParameters({ enable_fuzz: false }))

export function ratingFor(score: ReviewScore): Grade {
  if (score === 1) return Rating.Good
  if (score === 0.5) return Rating.Hard
  return Rating.Again
}

function toCard(p: CardProgress): Card {
  return {
    due: new Date(p.due),
    stability: p.stability,
    difficulty: p.difficulty,
    elapsed_days: p.elapsedDays,
    scheduled_days: p.scheduledDays,
    learning_steps: p.learningSteps,
    reps: p.reps,
    lapses: p.lapses,
    state: p.state,
    last_review: p.lastReview ? new Date(p.lastReview) : undefined,
  }
}

/** The new progress after one review; never changes `previous`. */
export function review(previous: CardProgress | undefined, score: ReviewScore, now: Date): CardProgress {
  const card = previous ? toCard(previous) : createEmptyCard(now)
  const next = scheduler.next(card, now, ratingFor(score)).card
  return {
    due: next.due.toISOString(),
    stability: next.stability,
    difficulty: next.difficulty,
    elapsedDays: next.elapsed_days,
    scheduledDays: next.scheduled_days,
    learningSteps: next.learning_steps,
    reps: next.reps,
    lapses: next.lapses,
    state: next.state,
    lastReview: next.last_review ? next.last_review.toISOString() : now.toISOString(),
    lastScore: score,
    bestScore: Math.max(previous?.bestScore ?? 0, score),
    updatedAt: now.toISOString(),
  }
}

export function isDue(progress: CardProgress | undefined, now: Date): boolean {
  return progress !== undefined && new Date(progress.due).getTime() <= now.getTime()
}

export interface TopicStats {
  total: number
  seen: number
  due: number
  /** Mean latest score over every card in the topic (unseen cards count 0), 0–100. */
  mastery: number
}

export function topicStats(cardIds: readonly string[], cards: Record<string, CardProgress>, now: Date): TopicStats {
  let seen = 0
  let due = 0
  let points = 0
  for (const id of cardIds) {
    const p = cards[id]
    if (!p) continue
    seen += 1
    points += p.lastScore
    if (isDue(p, now)) due += 1
  }
  const total = cardIds.length
  return { total, seen, due, mastery: total ? Math.round((100 * points) / total) : 0 }
}
