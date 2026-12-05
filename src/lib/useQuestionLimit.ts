"use client"
import { useEffect, useState } from "react"
import { MAX_QUESTIONS_PER_PAPER, type QuestionLimit } from "./toolLimits"

// The signed-in user's per-paper question limit (null = no limit). Starts at
// the normal-student limit and widens once the server confirms otherwise.
export interface QuestionLimitState {
  limit: QuestionLimit
  proUntil: string | null
  /** True once the server has answered (or failed); before that the student limit is assumed. */
  loaded: boolean
}

export function useQuestionLimit(): QuestionLimitState {
  const [state, setState] = useState<QuestionLimitState>({
    limit: MAX_QUESTIONS_PER_PAPER,
    proUntil: null,
    loaded: false,
  })

  useEffect(() => {
    let cancelled = false
    fetch("/api/tools/question-limit")
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (cancelled) return
        if (!data) { setState((s) => ({ ...s, loaded: true })); return }
        const limit = data.limit === null ? null : Number(data.limit) || MAX_QUESTIONS_PER_PAPER
        setState({ limit, proUntil: typeof data.proUntil === "string" ? data.proUntil : null, loaded: true })
      })
      .catch(() => {
        // Keep the student limit; the server enforces the real one anyway.
        if (!cancelled) setState((s) => ({ ...s, loaded: true }))
      })
    return () => { cancelled = true }
  }, [])

  return state
}
