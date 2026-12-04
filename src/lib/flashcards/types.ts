/**
 * Flashcard deck shapes. The deck file (src/data/flashcards/<code>.json) is written by
 * scripts/flashcards_igcse_physics.py publish; the server trims it per request and the
 * client renders what it is given.
 */

export type FlashcardTier = 1 | 2 | 3

export interface FlashcardPoint {
  text: string
  marks: number
  /** Question part, on "with the paper" cards only, e.g. "4(b)(ii)". */
  label?: string
}

export interface FlashcardQuestionRef {
  pageId: string
  paperKey: string
  label: string
}

export interface Flashcard {
  id: string
  /** "card" = a flashcard; "paper" = a question part answered from the paper itself. */
  kind: 'card' | 'paper'
  tier: FlashcardTier | null
  specRef: string | null
  specText: string
  marks: number
  front: string
  answerKind: 'points' | 'any_n'
  choose: number | null
  back: FlashcardPoint[]
  accept: string[]
  reject: string[]
  examined: number
  questions: FlashcardQuestionRef[]
  symbol?: string
}

/** A live question the cards link to, with what the Test Builder basket needs. */
export interface FlashcardQuestion {
  paperId: string
  questionNumber: string
  qpPageUrl: string
  msPageUrl: string | null
  difficulty: string
  topics: string[]
  hasDiagram: boolean
  textExcerpt: string
  year: number
  season: string
  paper: string
  marks?: number | null
}

export interface DeckTopic {
  number: string
  name: string
  cards: Flashcard[]
  paperCards: Flashcard[]
}

export interface DeckFile {
  version: string
  code: string
  name: string
  subjectId: string
  sittings: number
  topics: DeckTopic[]
  questions: Record<string, FlashcardQuestion>
}

export interface TopicSummary {
  number: string
  name: string
  cardCount: number
  paperCount: number
  /** Card ids, so the client can show progress for topics it has not opened. */
  cardIds: string[]
}

/** What the /flashcards page sends to the browser for one topic. */
export interface TopicDeckPayload {
  version: string
  code: string
  subjectName: string
  subjectId: string
  sittings: number
  signedIn: boolean
  topics: TopicSummary[]
  topic: DeckTopic
  /** Cards hidden because the visitor is signed out (full deck needs an account). */
  lockedCount: number
  questions: Record<string, FlashcardQuestion>
}
