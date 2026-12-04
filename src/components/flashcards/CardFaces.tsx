import type { Flashcard, FlashcardQuestion } from "@/lib/flashcards/types"
import { paperName } from "@/lib/flashcards/paperName"
import CircuitSymbol from "./CircuitSymbol"

function marksLabel(marks: number): string {
  return `${marks} mark${marks === 1 ? "" : "s"}`
}

function Tags({ card }: { card: Flashcard }) {
  if (card.kind === "paper") {
    return (
      <div className="gm-fc-tags">
        <span className="gm-fc-tag withpaper">With the paper</span>
        <span className="gm-fc-tag">{marksLabel(card.marks)}</span>
      </div>
    )
  }
  return (
    <div className="gm-fc-tags">
      <span className={`gm-fc-tag t${card.tier}`}>Tier {card.tier}</span>
      <span className="gm-fc-tag">Spec {card.specRef}</span>
      <span className="gm-fc-tag">{marksLabel(card.marks)}</span>
    </div>
  )
}

export function CardFront({ card, question }: { card: Flashcard; question?: FlashcardQuestion }) {
  if (card.kind === "paper") {
    const ref = card.questions[0]
    return (
      <>
        <Tags card={card} />
        <div className="gm-fc-q paperq">
          <span>{ref ? paperName(ref.paperKey).text : ""}</span>
          {card.front}
          <small>
            This question needs its diagram, data or set-up. Answer it from the paper
            {question ? " on the right" : ""}, then reveal the mark scheme.
          </small>
        </div>
      </>
    )
  }
  return (
    <>
      <Tags card={card} />
      <div className={`gm-fc-q${card.symbol ? " hassym" : ""}`}>
        {card.symbol && <CircuitSymbol name={card.symbol} />}
        <span>{card.front}</span>
      </div>
      <div className="gm-fc-hint">Click the card or press Space to reveal the answer</div>
    </>
  )
}

export function CardBack({ card, sittings }: { card: Flashcard; sittings: number }) {
  const paper = card.kind === "paper"
  const heading = paper ? "Mark scheme" : card.answerKind === "any_n" ? `Any ${card.choose} of these` : "Mark-scheme answer"
  let lastLabel = ""
  return (
    <>
      <Tags card={card} />
      {card.symbol && <div className="gm-fc-backsym"><CircuitSymbol name={card.symbol} small /></div>}
      <div className="gm-fc-label">{heading}</div>
      <ol className={`gm-fc-ans${paper ? " plain" : ""}`}>
        {card.back.map((p, i) => {
          const head = paper && p.label && p.label !== lastLabel ? p.label : null
          if (p.label) lastLabel = p.label
          return (
            <li key={i}>
              {head && <span className="gm-fc-sub">{head}</span>}
              {p.text} <span className="gm-fc-mk">({p.marks})</span>
            </li>
          )
        })}
      </ol>
      {(card.accept.length > 0 || card.reject.length > 0) && (
        <div className="gm-fc-notes">
          {card.accept.length > 0 && <div><b>Also accepted:</b> {card.accept.join(" / ")}</div>}
          {card.reject.length > 0 && <div><b>Not credited:</b> {card.reject.join(" / ")}</div>}
        </div>
      )}
      <div className="gm-fc-seen">
        {paper ? (
          <>Pearson&apos;s mark scheme for {card.questions[0] ? paperName(card.questions[0].paperKey).text : "this paper"}</>
        ) : (
          <>
            {card.examined > 0
              ? <><strong>Examined in {card.examined} of {sittings} sittings</strong> since 2019</>
              : "From the specification"}
            {" · "}Spec {card.specRef}: {card.specText}
          </>
        )}
      </div>
    </>
  )
}
