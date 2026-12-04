"use client"

import Link from "next/link"
import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import type { Flashcard, TopicDeckPayload, TopicSummary } from "@/lib/flashcards/types"
import { isDue, topicStats, type ReviewScore } from "@/lib/flashcards/scheduler"
import { localDay, streak } from "@/lib/flashcards/progressStore"
import { paperName } from "@/lib/flashcards/paperName"
import { addToBasket, readBasket, toQuestionItem, writeBasket } from "@/lib/flashcards/testBasket"
import { MAX_QUESTIONS_PER_PAPER } from "@/lib/toolLimits"
import { CardBack, CardFront } from "./CardFaces"
import PapersPane from "./PapersPane"
import QuestionViewer, { type ViewerDoc } from "./QuestionViewer"
import TopicMenu from "./TopicMenu"
import { useFlashcardProgress } from "./useFlashcardProgress"
import "./flashcards.css"

type Section = "all" | "1" | "2" | "3" | "paper" | "due"
const SECTIONS: { id: Section; label: string; locked: boolean }[] = [
  { id: "all", label: "All cards", locked: false },
  { id: "1", label: "Tier 1 · Basics", locked: false },
  { id: "2", label: "Tier 2 · Explain", locked: true },
  { id: "3", label: "Tier 3 · Extended", locked: true },
  { id: "paper", label: "With the paper", locked: true },
  { id: "due", label: "Due for review", locked: false },
]
const ANIM_MS = 380
const TOAST_MS = 6000
const SCORE_KEYS: Record<string, ReviewScore> = { "1": 0, "2": 0.5, "3": 1 }
const SYNC_TEXT = {
  off: "Progress is saved on this device",
  syncing: "Syncing progress…",
  synced: "Progress saved to your account",
  unavailable: "Progress is saved on this device",
  error: "Couldn't reach your account; progress is saved on this device",
} as const

interface Toast { text: string; link: boolean }
interface FlashcardsAppProps { payload: TopicDeckPayload; userId: string | null }

export default function FlashcardsApp({ payload, userId }: FlashcardsAppProps) {
  const { topic, questions, signedIn } = payload
  const { store, rate, sync } = useFlashcardProgress(payload.code, userId)
  const [section, setSection] = useState<Section>("all")
  const [pos, setPos] = useState(0)
  const [flipped, setFlipped] = useState(false)
  const [picked, setPicked] = useState<number | null>(null)
  const [doc, setDoc] = useState<ViewerDoc>("qp")
  const [motion, setMotion] = useState("enter-stack")
  const [session, setSession] = useState<ReviewScore[]>([])
  const [toast, setToast] = useState<Toast | null>(null)
  const [now, setNow] = useState(() => new Date())
  const busy = useRef(false)
  const generation = useRef(0)
  const timers = useRef<number[]>([])
  const toastTimer = useRef<number | null>(null)

  // Due counts move with time: refresh "now" after every review and when the tab regains focus.
  useEffect(() => { setNow(new Date()) }, [store])
  useEffect(() => {
    const refresh = () => setNow(new Date())
    window.addEventListener("focus", refresh)
    return () => window.removeEventListener("focus", refresh)
  }, [])

  const deck: Flashcard[] = useMemo(() => {
    if (section === "paper") return topic.paperCards
    if (section === "due") return topic.cards.filter(c => isDue(store.cards[c.id], now))
    if (section === "all") return topic.cards
    return topic.cards.filter(c => String(c.tier) === section)
  }, [section, topic, store, now])
  // The deck can shrink under the current position (a rated "due" card drops out; account progress arrives).
  const index = Math.min(pos, Math.max(0, deck.length - 1))
  const card = deck[index] as Flashcard | undefined
  const lockedSection = !signedIn && Boolean(SECTIONS.find(s => s.id === section)?.locked)

  const clearTimers = () => {
    timers.current.forEach(t => window.clearTimeout(t))
    timers.current = []
  }
  const later = (fn: () => void, ms: number) => {
    const gen = generation.current
    timers.current.push(window.setTimeout(() => { if (gen === generation.current) fn() }, ms))
  }
  useEffect(() => () => {
    clearTimers()
    if (toastTimer.current) window.clearTimeout(toastTimer.current)
  }, [])

  const resetCard = useCallback((c: Flashcard | undefined) => {
    setFlipped(false)
    setPicked(c?.kind === "paper" && c.questions.length ? 0 : null)
    setDoc("qp")
  }, [])

  // A new section or topic starts a fresh deck; animations still running for the old one are dropped.
  useEffect(() => {
    generation.current += 1
    clearTimers()
    busy.current = false
    setPos(0)
    resetCard(deck[0])
    setMotion("enter-stack")
  }, [section, topic.number]) // eslint-disable-line react-hooks/exhaustive-deps

  const go = useCallback((step: number) => {
    const target = index + step
    if (busy.current || target < 0 || target >= deck.length) return
    busy.current = true
    setMotion(step > 0 ? "leave-left" : "leave-right")
    later(() => {
      setPos(target)
      resetCard(deck[target])
      setMotion(step > 0 ? "enter-stack" : "enter-left")
      later(() => { busy.current = false }, ANIM_MS)
    }, ANIM_MS)
  }, [index, deck, resetCard])

  const flip = useCallback(() => {
    if (busy.current || !card) return
    if (!flipped && card.kind === "paper") setDoc("ms")
    setFlipped(!flipped)
  }, [card, flipped])

  const onRate = useCallback((score: ReviewScore) => {
    if (busy.current || !card || !flipped) return
    rate(card.id, score)
    setSession(s => [...s, score])
    if (section === "due") {
      // The rated card is no longer due, so it drops out and the next one takes its place.
      resetCard(undefined)
      setMotion("enter-stack")
    } else if (index < deck.length - 1) {
      go(1)
    } else {
      setFlipped(false) // last card: back to its front so it cannot be rated twice
    }
  }, [card, flipped, rate, section, index, deck.length, go, resetCard])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || e.repeat) return
      const el = e.target as HTMLElement
      if (el.closest("input, textarea, select, [contenteditable=true]")) return
      if (e.key === " ") {
        if (el.closest("button, a, [role=tab], [role=option]")) return // Space activates the focused control
        e.preventDefault()
        flip()
      } else if (e.key === "ArrowRight") go(1)
      else if (e.key === "ArrowLeft") go(-1)
      else if (e.key in SCORE_KEYS) onRate(SCORE_KEYS[e.key])
    }
    document.addEventListener("keydown", onKey)
    return () => document.removeEventListener("keydown", onKey)
  }, [flip, go, onRate])

  const showToast = (next: Toast) => {
    if (toastTimer.current) window.clearTimeout(toastTimer.current)
    setToast(next)
    toastTimer.current = window.setTimeout(() => setToast(null), TOAST_MS)
  }

  const addToTest = (indexes: number[]) => {
    if (!card) return
    const items = indexes
      .map(i => card.questions[i])
      .filter(ref => ref && questions[ref.pageId])
      .map(ref => toQuestionItem(ref.pageId, questions[ref.pageId]))
    const change = addToBasket(readBasket(), payload.subjectId, items)
    if (change.replacedOtherSubject && !window.confirm(`Your Test Builder basket holds another subject. Replace it with these ${payload.subjectName} questions?`)) return
    if (!writeBasket(change.basket)) { showToast({ text: "Your browser blocked saving the basket.", link: false }); return }
    const total = change.basket.items.length
    const over = total > MAX_QUESTIONS_PER_PAPER ? ` Free accounts can build up to ${MAX_QUESTIONS_PER_PAPER} per test.` : ""
    showToast({ text: `${change.added ? `Added ${change.added}` : "Already in your test"} · ${total} in your test.${over}`, link: true })
  }

  const statsFor = (t: TopicSummary) => topicStats(t.cardIds, store.cards, now)
  const today = store.days[localDay(now)]
  const days = streak(store.days, now)
  const dueHere = topic.cards.filter(c => isDue(store.cards[c.id], now)).length
  const sessionScore = session.reduce<number>((a, b) => a + b, 0)
  const pickedRef = card && picked !== null ? card.questions[picked] : undefined
  const pickedQuestion = pickedRef ? questions[pickedRef.pageId] ?? null : null
  const loginHref = `/login?next=${encodeURIComponent(`/flashcards?topic=${topic.number}`)}`

  return (
    <div className="gm-fc">
      <div className="gm-fc-head">
        <div>
          <div className="gm-fc-crumb">Edexcel IGCSE {payload.subjectName} ({payload.code}) · Flashcards</div>
          <TopicMenu topics={payload.topics} current={topic.number} statsFor={statsFor} />
        </div>
        <div className="gm-fc-chips" role="tablist" aria-label="Card sections">
          {SECTIONS.map(s => (
            <button
              key={s.id} type="button" role="tab" aria-selected={section === s.id}
              className={`gm-fc-chip${section === s.id ? " on" : ""}${s.id === "paper" ? " dashed" : ""}`}
              onClick={() => setSection(s.id)}
            >
              {!signedIn && s.locked ? "🔒 " : ""}{s.label}{s.id === "due" && dueHere ? ` (${dueHere})` : ""}
            </button>
          ))}
        </div>
        <div className="gm-fc-stats">
          <span>{session.length ? `Session ${sessionScore.toFixed(1)} / ${session.length}` : "Not scored yet"}</span>
          <span>Today {today?.reviews ?? 0} · Streak {days} day{days === 1 ? "" : "s"}</span>
          <span className="gm-fc-sync">{SYNC_TEXT[sync]}</span>
        </div>
      </div>

      <div className="gm-fc-app">
        <PapersPane card={lockedSection ? undefined : card} picked={picked} onPick={i => { setPicked(i); setDoc("qp") }} onAdd={addToTest} />

        <main className="gm-fc-centre">
          {lockedSection ? (
            <div className="gm-fc-lock">
              <h2>Sign in to unlock the full deck</h2>
              <p>
                Tier 1 basics are free. Sign in (it&apos;s free) for {payload.lockedCount} more cards in this topic:
                explanations, calculations, practicals and questions to answer with the paper.
              </p>
              <Link className="gm-fc-primary" href={loginHref}>Sign in</Link>
            </div>
          ) : !card ? (
            <div className="gm-fc-lock">
              <h2>{section === "due" ? "Nothing due for review" : "No cards here yet"}</h2>
              <p>{section === "due" ? "Cards you rate come back here when they are due. Try All cards." : "Pick another section."}</p>
            </div>
          ) : (
            <>
              <div className="gm-fc-progress">
                <span>Card {index + 1} of {deck.length}</span>
                <div className="gm-fc-bar"><i style={{ width: `${(100 * (index + 1)) / deck.length}%` }} /></div>
              </div>
              <div className="gm-fc-deck">
                <div className={`gm-fc-ghost g2${index >= deck.length - 2 ? " hide" : ""}`} />
                <div className={`gm-fc-ghost g1${index >= deck.length - 1 ? " hide" : ""}`} />
                <div
                  className={`gm-fc-mover ${motion}`} onClick={flip} role="button" tabIndex={0}
                  aria-label={flipped ? "Show the question" : "Reveal the answer"}
                  onKeyDown={e => { if (e.key === "Enter") { e.preventDefault(); flip() } }}
                >
                  <div className={`gm-fc-card${flipped ? " flip" : ""}`}>
                    <div className="gm-fc-face"><CardFront card={card} question={pickedQuestion ?? undefined} /></div>
                    <div className="gm-fc-face back"><CardBack card={card} sittings={payload.sittings} /></div>
                  </div>
                </div>
              </div>
              <div className="gm-fc-controls">
                <button type="button" className="gm-fc-nav" onClick={() => go(-1)} disabled={index === 0} aria-label="Previous card">‹</button>
                {!flipped ? (
                  <button type="button" className="gm-fc-primary" onClick={flip}>
                    {card.kind === "paper" ? "Show the mark scheme" : "Reveal answer"}
                  </button>
                ) : (
                  <div className="gm-fc-rate">
                    <button type="button" className="r0" onClick={() => onRate(0)}>Missed</button>
                    <button type="button" className="r1" onClick={() => onRate(0.5)}>Partly</button>
                    <button type="button" className="r2" onClick={() => onRate(1)}>Got it</button>
                  </div>
                )}
                <button type="button" className="gm-fc-nav" onClick={() => go(1)} disabled={index >= deck.length - 1} aria-label="Next card">›</button>
              </div>
              <div className="gm-fc-keys">Space: flip · ← →: move through the deck · 1 / 2 / 3: Missed / Partly / Got it</div>
            </>
          )}
          {!signedIn && !lockedSection && payload.lockedCount > 0 && (
            <p className="gm-fc-upsell">
              Showing the free Tier 1 basics. <Link href={loginHref}>Sign in</Link> for {payload.lockedCount} more cards in this topic.
            </p>
          )}
        </main>

        <QuestionViewer
          title={pickedRef ? `${paperName(pickedRef.paperKey).text} · Q${pickedRef.label}` : ""}
          question={lockedSection ? null : pickedQuestion} doc={doc} onDoc={setDoc}
        />
      </div>

      {toast && (
        <div className="gm-fc-toast" role="status">
          {toast.text}
          {toast.link && (signedIn
            ? <Link href="/test-builder">Open the Test Builder →</Link>
            : <Link href={`/login?next=${encodeURIComponent("/test-builder")}`}>Sign in to build the test →</Link>)}
        </div>
      )}
    </div>
  )
}
