"use client"

import Link from "next/link"
import { useEffect, useRef, useState } from "react"
import type { TopicSummary } from "@/lib/flashcards/types"
import type { TopicStats } from "@/lib/flashcards/scheduler"

interface TopicMenuProps {
  topics: TopicSummary[]
  current: string
  statsFor: (topic: TopicSummary) => TopicStats
}

/** The topic title in the header; opens a list of every topic with its progress. */
export default function TopicMenu({ topics, current, statsFor }: TopicMenuProps) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  const active = topics.find(t => t.number === current)

  useEffect(() => {
    if (!open) return
    const onDown = (e: PointerEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false)
    }
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false) }
    document.addEventListener("pointerdown", onDown)
    document.addEventListener("keydown", onKey)
    return () => {
      document.removeEventListener("pointerdown", onDown)
      document.removeEventListener("keydown", onKey)
    }
  }, [open])

  return (
    <div className="gm-fc-topicbox" ref={ref}>
      <button
        type="button" className="gm-fc-topicbtn" aria-haspopup="listbox" aria-expanded={open}
        onClick={() => setOpen(v => !v)}
      >
        <span>Topic {active?.number}: {active?.name}</span> <i aria-hidden="true">▾</i>
      </button>
      {open && (
        <div className="gm-fc-topicmenu" role="listbox">
          {topics.map(t => {
            const s = statsFor(t)
            return (
              <Link
                key={t.number} href={`/flashcards?topic=${t.number}`} role="option"
                aria-selected={t.number === current} className={t.number === current ? "on" : ""}
                onClick={() => setOpen(false)} scroll={false}
              >
                <b>Topic {t.number}</b> {t.name}
                <span>
                  {t.cardCount} cards{t.paperCount ? ` · ${t.paperCount} with the paper` : ""}
                  {s.seen > 0 && ` · ${s.mastery}% mastered${s.due ? ` · ${s.due} due` : ""}`}
                </span>
                <em className="gm-fc-minibar"><i style={{ width: `${s.mastery}%` }} /></em>
              </Link>
            )
          })}
        </div>
      )}
    </div>
  )
}
