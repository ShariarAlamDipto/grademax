"use client"

import type { Flashcard } from "@/lib/flashcards/types"
import { paperName } from "@/lib/flashcards/paperName"

interface PapersPaneProps {
  card: Flashcard | undefined
  picked: number | null
  onPick: (index: number) => void
  onAdd: (indexes: number[]) => void
}

/** Left column: the past-paper questions behind the current card, newest first, by year. */
export default function PapersPane({ card, picked, onPick, onAdd }: PapersPaneProps) {
  const questions = card?.questions ?? []
  let year = ""
  return (
    <aside className="gm-fc-pane gm-fc-papers-pane">
      <h3>Seen in past papers</h3>
      <div className="gm-fc-papers">
        {questions.length === 0 && <div className="gm-fc-empty">No past-paper question is linked to this card.</div>}
        {questions.map((q, i) => {
          const name = paperName(q.paperKey)
          const showYear = name.year !== year
          year = name.year
          return (
            <div key={`${q.pageId}-${i}`}>
              {showYear && <div className="gm-fc-yr">{name.year}</div>}
              <div className={`gm-fc-paper${picked === i ? " on" : ""}`}>
                <button type="button" className="gm-fc-paper-open" onClick={() => onPick(i)}>
                  <b>{name.text}</b>
                  <span>Question {q.label}</span>
                </button>
                <button
                  type="button" className="gm-fc-add" title="Add this question to a test"
                  aria-label={`Add ${name.text} question ${q.label} to a test`} onClick={() => onAdd([i])}
                >
                  + Test
                </button>
              </div>
            </div>
          )
        })}
      </div>
      {questions.length > 1 && (
        <button type="button" className="gm-fc-addall" onClick={() => onAdd(questions.map((_, i) => i))}>
          Add all {questions.length} to a test
        </button>
      )}
    </aside>
  )
}
