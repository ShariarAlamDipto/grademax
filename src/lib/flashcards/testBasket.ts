/**
 * "Add to test": put flashcard-linked questions into the Test Builder basket.
 * The Test Builder restores its basket from sessionStorage on load (basketStorage.ts),
 * so writing that key and opening /test-builder is the whole hand-off.
 */
import type { QuestionItem } from "@/components/test-builder/QuestionCard"
import { BASKET_STORAGE_KEY, parseStoredBasket, serializeBasket, type StoredBasket } from "@/lib/basketStorage"
import type { FlashcardQuestion } from "./types"

export const DEFAULT_TEST_TITLE = "Flashcard practice"

export function toQuestionItem(pageId: string, q: FlashcardQuestion): QuestionItem {
  return {
    id: pageId,
    questionNumber: q.questionNumber,
    marks: q.marks ?? null,
    topics: q.topics,
    difficulty: q.difficulty,
    qpPageUrl: q.qpPageUrl,
    msPageUrl: q.msPageUrl,
    hasDiagram: q.hasDiagram,
    textExcerpt: q.textExcerpt,
    year: q.year,
    season: q.season,
    paper: q.paper,
  }
}

export interface BasketChange {
  basket: StoredBasket
  added: number
  /** True when a basket for another subject was replaced. */
  replacedOtherSubject: boolean
}

/** The basket after adding `items` (duplicates skipped); `existing` is unchanged. */
export function addToBasket(existing: StoredBasket | null, subjectId: string, items: QuestionItem[]): BasketChange {
  const sameSubject = existing !== null && existing.subjectId === subjectId
  const base = sameSubject ? existing.items : []
  const have = new Set(base.map(i => i.id))
  const fresh: QuestionItem[] = []
  for (const item of items) {
    if (have.has(item.id)) continue
    have.add(item.id)
    fresh.push(item)
  }
  return {
    basket: {
      subjectId,
      title: sameSubject ? existing.title : DEFAULT_TEST_TITLE,
      items: [...base, ...fresh],
    },
    added: fresh.length,
    replacedOtherSubject: existing !== null && !sameSubject && existing.items.length > 0,
  }
}

export function readBasket(): StoredBasket | null {
  try {
    return parseStoredBasket(window.sessionStorage.getItem(BASKET_STORAGE_KEY))
  } catch {
    return null
  }
}

export function writeBasket(basket: StoredBasket): boolean {
  try {
    window.sessionStorage.setItem(BASKET_STORAGE_KEY, serializeBasket(basket))
    return true
  } catch {
    return false
  }
}
