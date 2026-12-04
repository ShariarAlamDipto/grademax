"use client"

import dynamic from "next/dynamic"
import type { FlashcardQuestion } from "@/lib/flashcards/types"

const MultiPagePdfPreview = dynamic(() => import("@/components/MultiPagePdfPreview"), {
  ssr: false,
  loading: () => <div className="gm-fc-empty">Loading the paper…</div>,
})

export type ViewerDoc = "qp" | "ms"

interface QuestionViewerProps {
  title: string
  question: FlashcardQuestion | null
  doc: ViewerDoc
  onDoc: (doc: ViewerDoc) => void
}

/** Right column: the chosen past-paper question, or its mark scheme. */
export default function QuestionViewer({ title, question, doc, onDoc }: QuestionViewerProps) {
  const url = question ? (doc === "qp" ? question.qpPageUrl : question.msPageUrl) : null
  return (
    <section className="gm-fc-pane gm-fc-viewer">
      <div className="gm-fc-viewer-head">
        <div className="gm-fc-viewer-title">{question ? title : "Past-paper question"}</div>
        <div className="gm-fc-toggle" role="tablist" aria-label="Question or mark scheme">
          <button type="button" role="tab" aria-selected={doc === "qp"} className={doc === "qp" ? "on" : ""} onClick={() => onDoc("qp")}>
            Question
          </button>
          <button
            type="button" role="tab" aria-selected={doc === "ms"} className={doc === "ms" ? "on" : ""}
            onClick={() => onDoc("ms")} disabled={!question?.msPageUrl}
          >
            Mark scheme
          </button>
        </div>
        {url && <a className="gm-fc-open" href={url} target="_blank" rel="noopener noreferrer">Open ↗</a>}
      </div>
      <div className="gm-fc-viewer-body">
        {url
          ? <MultiPagePdfPreview key={url} url={url} maxPages={8} />
          : <div className="gm-fc-empty">Choose a past-paper question on the left to see it here, then switch to its mark scheme.</div>}
      </div>
    </section>
  )
}
