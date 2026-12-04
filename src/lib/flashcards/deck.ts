// Server only (imported by src/app/flashcards/page.tsx alone): the full deck file and the marks tables must never
// reach a client bundle. Not `import "server-only"`: that throws under the node:test runner used for these modules.
import physicsDeck from "@/data/flashcards/4PH1.json"
import { getQuestionMarks } from "@/lib/questionMarks"
import type { DeckFile, DeckTopic, Flashcard, FlashcardQuestion, TopicDeckPayload } from "./types"

/** Decks the site serves, by subject code. One file per subject, written by the publish step. */
const DECKS: Record<string, DeckFile> = {
  "4PH1": physicsDeck as unknown as DeckFile,
}

export const DEFAULT_FLASHCARD_SUBJECT = "4PH1"

export function getDeck(code: string): DeckFile | null {
  return DECKS[code] ?? null
}

/** Only the fields the page renders, so nothing added to the deck file later leaks to the browser. */
function pickCard(c: Flashcard): Flashcard {
  const card: Flashcard = {
    id: c.id, kind: c.kind, tier: c.tier, specRef: c.specRef, specText: c.specText, marks: c.marks,
    front: c.front, answerKind: c.answerKind, choose: c.choose,
    back: c.back.map(p => (p.label ? { text: p.text, marks: p.marks, label: p.label } : { text: p.text, marks: p.marks })),
    accept: [...c.accept], reject: [...c.reject], examined: c.examined,
    questions: c.questions.map(q => ({ pageId: q.pageId, paperKey: q.paperKey, label: q.label })),
  }
  return c.symbol ? { ...card, symbol: c.symbol } : card
}

/** Signed-out visitors get Tier 1 only (user decision, 4 Dec 2026); the rest needs an account. */
export function visibleTopic(topic: DeckTopic, signedIn: boolean): { topic: DeckTopic; lockedCount: number } {
  const cards = (signedIn ? topic.cards : topic.cards.filter(c => c.tier === 1)).map(pickCard)
  const paperCards = signedIn ? topic.paperCards.map(pickCard) : []
  return {
    topic: { number: topic.number, name: topic.name, cards, paperCards },
    lockedCount: topic.cards.length - cards.length + topic.paperCards.length - paperCards.length,
  }
}

export function pickTopicNumber(deck: DeckFile, requested: string | undefined): string {
  const known = deck.topics.map(t => t.number)
  return requested && known.includes(requested) ? requested : known[0]
}

/** One topic of a deck, trimmed for the visitor, with only the questions its cards link to. */
export function buildTopicPayload(deck: DeckFile, topicNumber: string, signedIn: boolean): TopicDeckPayload {
  const full = deck.topics.find(t => t.number === topicNumber) ?? deck.topics[0]
  const { topic, lockedCount } = visibleTopic(full, signedIn)
  const questions: Record<string, FlashcardQuestion> = {}
  for (const card of [...topic.cards, ...topic.paperCards]) {
    for (const ref of card.questions) {
      const q = deck.questions[ref.pageId]
      if (q && !questions[ref.pageId]) {
        questions[ref.pageId] = { ...q, marks: getQuestionMarks(q.paperId, q.questionNumber) }
      }
    }
  }
  return {
    version: deck.version,
    code: deck.code,
    subjectName: deck.name,
    subjectId: deck.subjectId,
    sittings: deck.sittings,
    signedIn,
    topics: deck.topics.map(t => ({
      number: t.number,
      name: t.name,
      cardCount: signedIn ? t.cards.length : t.cards.filter(c => c.tier === 1).length,
      paperCount: signedIn ? t.paperCards.length : 0,
      cardIds: (signedIn ? t.cards : t.cards.filter(c => c.tier === 1)).map(c => c.id),
    })),
    topic,
    lockedCount,
    questions,
  }
}
