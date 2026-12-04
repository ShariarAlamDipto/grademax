import { test } from "node:test"
import assert from "node:assert/strict"
import { isDue, review, topicStats } from "../src/lib/flashcards/scheduler"
import {
  EMPTY_PROGRESS, isCardId, isCardProgress, localDay, mergeProgress, parseProgress, recordReview, storageKey, streak,
} from "../src/lib/flashcards/progressStore"
import { addToBasket, DEFAULT_TEST_TITLE } from "../src/lib/flashcards/testBasket"
import { paperName } from "../src/lib/flashcards/paperName"
import { buildTopicPayload, getDeck, pickTopicNumber, visibleTopic } from "../src/lib/flashcards/deck"
import type { DeckTopic, Flashcard } from "../src/lib/flashcards/types"
import type { QuestionItem } from "../src/components/test-builder/QuestionCard"

const NOW = new Date("2026-12-04T10:00:00Z")
const HOUR = 3600 * 1000

test("a missed card comes back sooner than one you got right", () => {
  const missed = review(undefined, 0, NOW)
  const got = review(undefined, 1, NOW)
  assert.ok(Date.parse(missed.due) <= Date.parse(got.due))
  assert.equal(got.reps, 1)
  assert.equal(got.lastScore, 1)
  // Reviewed again a day later and right again: the interval grows.
  const again = review(got, 1, new Date(NOW.getTime() + 24 * HOUR))
  assert.ok(Date.parse(again.due) - (NOW.getTime() + 24 * HOUR) > Date.parse(got.due) - NOW.getTime())
  assert.equal(again.reps, 2)
})

test("best score never goes down and isDue follows the due date", () => {
  const first = review(undefined, 1, NOW)
  const second = review(first, 0, new Date(Date.parse(first.due) + HOUR))
  assert.equal(second.bestScore, 1)
  assert.equal(second.lastScore, 0)
  assert.equal(isDue(second, new Date(Date.parse(second.due) + 1)), true)
  assert.equal(isDue(second, new Date(Date.parse(second.due) - HOUR)), false)
  assert.equal(isDue(undefined, NOW), false)
})

test("topic stats count unseen cards as 0 towards mastery", () => {
  const cards = { a: review(undefined, 1, NOW), b: review(undefined, 0.5, NOW) }
  const stats = topicStats(["a", "b", "c", "d"], cards, NOW)
  assert.equal(stats.total, 4)
  assert.equal(stats.seen, 2)
  assert.equal(stats.mastery, 38) // (1 + 0.5) / 4
})

test("recordReview returns a new store and adds to today's totals", () => {
  const one = recordReview(EMPTY_PROGRESS, "c1", 1, NOW)
  const two = recordReview(one, "c2", 0.5, NOW)
  assert.deepEqual(EMPTY_PROGRESS, { cards: {}, days: {} })
  assert.equal(Object.keys(one.cards).length, 1)
  assert.deepEqual(two.days[localDay(NOW)], { reviews: 2, points: 1.5 })
})

test("stored progress is validated on the way back in", () => {
  assert.deepEqual(parseProgress("not json"), EMPTY_PROGRESS)
  assert.deepEqual(parseProgress(null), EMPTY_PROGRESS)
  const good = recordReview(EMPTY_PROGRESS, "c1", 1, NOW)
  const tampered = JSON.stringify({
    cards: { ...good.cards, bad: { due: "nope" } },
    days: { ...good.days, "not-a-day": { reviews: 1, points: 1 } },
  })
  const parsed = parseProgress(tampered)
  assert.deepEqual(Object.keys(parsed.cards), ["c1"])
  assert.deepEqual(Object.keys(parsed.days), [localDay(NOW)])
})

test("merging device and account copies keeps the newer record per card", () => {
  const older = recordReview(EMPTY_PROGRESS, "c1", 0, NOW)
  const newer = recordReview(EMPTY_PROGRESS, "c1", 1, new Date(NOW.getTime() + HOUR))
  assert.equal(mergeProgress(older, newer).cards.c1.lastScore, 1)
  assert.equal(mergeProgress(newer, older).cards.c1.lastScore, 1)
})

test("streak counts consecutive days ending today or yesterday", () => {
  const day = (offset: number) => localDay(new Date(NOW.getTime() - offset * 24 * HOUR))
  const days = { [day(1)]: { reviews: 3, points: 2 }, [day(2)]: { reviews: 1, points: 1 }, [day(4)]: { reviews: 5, points: 5 } }
  assert.equal(streak(days, NOW), 2)
  assert.equal(streak({ ...days, [day(0)]: { reviews: 1, points: 1 } }, NOW), 3)
  assert.equal(streak({}, NOW), 0)
})

const item = (id: string): QuestionItem => ({
  id, questionNumber: "1", marks: 3, topics: ["2"], difficulty: "easy", qpPageUrl: "https://x/q.pdf", msPageUrl: null,
  hasDiagram: false, textExcerpt: "", year: 2024, season: "may-jun", paper: "1",
})

test("adding to the Test Builder basket skips duplicates and keeps the title", () => {
  const first = addToBasket(null, "phys", [item("a"), item("b"), item("a")])
  assert.equal(first.added, 2)
  assert.equal(first.basket.title, DEFAULT_TEST_TITLE)
  const titled = { ...first.basket, title: "My test" }
  const second = addToBasket(titled, "phys", [item("b"), item("c")])
  assert.equal(second.added, 1)
  assert.deepEqual(second.basket.items.map(i => i.id), ["a", "b", "c"])
  assert.equal(second.basket.title, "My test")
  assert.equal(second.replacedOtherSubject, false)
  assert.equal(titled.items.length, 2) // unchanged
})

test("a basket for another subject is reported as replaced", () => {
  const other = addToBasket(null, "chem", [item("x")]).basket
  const change = addToBasket(other, "phys", [item("a")])
  assert.equal(change.replacedOtherSubject, true)
  assert.deepEqual(change.basket.items.map(i => i.id), ["a"])
})

test("paper names read every component style", () => {
  assert.deepEqual(paperName("2022_may-jun_P1R"), { year: "2022", text: "June 2022 · Paper 1R" })
  assert.equal(paperName("2019_may-jun_1P").text, "June 2019 · Paper 1")
  assert.equal(paperName("2026_may-jun_P2PR").text, "June 2026 · Paper 2R")
  assert.equal(paperName("2021_jan_P2").text, "January 2021 · Paper 2")
})

const card = (id: string, tier: 1 | 2 | 3): Flashcard => ({
  id, kind: "card", tier, specRef: "2.1", specText: "", marks: 1, front: id, answerKind: "points", choose: null,
  back: [{ text: "x", marks: 1 }], accept: [], reject: [], examined: 1, questions: [],
})

test("signed-out visitors see Tier 1 only, with the rest counted as locked", () => {
  const topic: DeckTopic = {
    number: "2", name: "Electricity",
    cards: [card("a", 1), card("b", 2), card("c", 3)],
    paperCards: [{ ...card("p", 1), kind: "paper", tier: null }],
  }
  const out = visibleTopic(topic, false)
  assert.deepEqual(out.topic.cards.map(c => c.id), ["a"])
  assert.equal(out.topic.paperCards.length, 0)
  assert.equal(out.lockedCount, 3)
  assert.equal(visibleTopic(topic, true).lockedCount, 0)
})

test("the published Physics deck loads and trims per topic", () => {
  const deck = getDeck("4PH1")
  assert.ok(deck)
  assert.equal(deck.topics.length, 8)
  assert.equal(pickTopicNumber(deck, "99"), "1")
  assert.equal(pickTopicNumber(deck, "3"), "3")
  const payload = buildTopicPayload(deck, "2", false)
  assert.ok(payload.topic.cards.every(c => c.tier === 1))
  for (const c of payload.topic.cards) {
    for (const q of c.questions) assert.ok(payload.questions[q.pageId], `question ${q.pageId} missing`)
  }
  const full = buildTopicPayload(deck, "2", true)
  assert.ok(full.topic.cards.length > payload.topic.cards.length)
  assert.ok(Object.values(full.questions).every(q => q.qpPageUrl.startsWith("https://")))
})

test("stored records must fit the account table's limits", () => {
  const good = review(undefined, 1, NOW)
  assert.equal(isCardProgress(good), true)
  assert.equal(isCardProgress({ ...good, lastScore: 0.7 }), false)
  assert.equal(isCardProgress({ ...good, reps: 1.5 }), false)
  assert.equal(isCardProgress({ ...good, lapses: -1 }), false)
  assert.equal(isCardProgress({ ...good, state: 9 }), false)
  assert.equal(isCardId("4PH1-2.13-01"), true)
  assert.equal(isCardId("x"), false)
})

test("each account keeps its own copy on a shared device", () => {
  assert.equal(storageKey("4PH1"), "gm:flashcards:4PH1:v1")
  assert.notEqual(storageKey("4PH1", "user-a"), storageKey("4PH1", "user-b"))
})

test("signed-out payloads carry only the rendered card fields", () => {
  const deck = getDeck("4PH1")
  assert.ok(deck)
  const extra = { ...deck.topics[0].cards[0], secretNote: "x" } as unknown as Flashcard
  const topic = { ...deck.topics[0], cards: [extra] }
  const out = visibleTopic(topic, true)
  assert.equal("secretNote" in out.topic.cards[0], false)
})
