"use client"
import { useCallback, useEffect, useRef, useState } from "react"
import { useAuth } from "@/context/AuthContext"
import { proDaysLeft } from "@/lib/toolLimits"
import { PRO_CELEBRATED_KEY_PREFIX as SEEN_KEY_PREFIX, shouldCelebratePro } from "@/lib/proCelebration"
import PartyPopperArt from "./pro/PartyPopperArt"
import ConfettiBurst from "./pro/ConfettiBurst"
import "./pro-celebration.css"

const RECHECK_THROTTLE_MS = 5 * 60 * 1000
const DAY_MS = 24 * 60 * 60 * 1000

function formatDate(iso: string): string {
  return new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" })
}

function rememberSeen(userId: string | null, proUntil: string | null): void {
  if (!userId || !proUntil) return
  try { localStorage.setItem(SEEN_KEY_PREFIX + userId, proUntil) } catch { /* storage blocked */ }
}

// Celebrates a Pro Student Pack grant. The admin grant only writes
// profiles.pro_until, so the student's browser notices a new expiry date it
// has not celebrated yet (remembered per user in localStorage) and shows the
// popup once. Checks run on sign-in and when the tab regains focus, throttled.
export default function ProCelebration() {
  const { user } = useAuth()
  const userId = user?.id ?? null
  const [proUntil, setProUntil] = useState<string | null>(null)
  const lastCheck = useRef(0)
  const artRef = useRef<HTMLDivElement>(null)

  const check = useCallback(async () => {
    if (!userId) return
    lastCheck.current = Date.now()
    try {
      const res = await fetch("/api/tools/question-limit", { cache: "no-store" })
      if (!res.ok) return
      const data: unknown = await res.json()
      const until = (data as { proUntil?: unknown })?.proUntil
      let seen: string | null = null
      try { seen = localStorage.getItem(SEEN_KEY_PREFIX + userId) } catch { /* storage blocked */ }
      if (shouldCelebratePro(until, seen)) setProUntil(until)
    } catch {
      // Best effort: a missed celebration is retried on the next check.
    }
  }, [userId])

  // Development only: `?pro-preview=15` (or 30) shows the popup without a
  // real grant, so it can be checked locally without writing to the live DB.
  useEffect(() => {
    if (process.env.NODE_ENV === "production") return
    const days = Number(new URLSearchParams(window.location.search).get("pro-preview"))
    if (days > 0) setProUntil(new Date(Date.now() + days * DAY_MS).toISOString())
  }, [])

  useEffect(() => {
    void check()
    const onVisible = () => {
      if (document.visibilityState === "visible" && Date.now() - lastCheck.current > RECHECK_THROTTLE_MS) void check()
    }
    document.addEventListener("visibilitychange", onVisible)
    return () => document.removeEventListener("visibilitychange", onVisible)
  }, [check])

  // Mark as seen as soon as it shows, so a reload mid-popup does not repeat it.
  useEffect(() => { rememberSeen(userId, proUntil) }, [userId, proUntil])

  const dismiss = useCallback(() => {
    rememberSeen(userId, proUntil)
    setProUntil(null)
  }, [userId, proUntil])

  useEffect(() => {
    if (!proUntil) return
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") dismiss() }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [proUntil, dismiss])

  if (!proUntil) return null
  const daysLeft = proDaysLeft(proUntil)

  return (
    <>
      <div className="gm-proc-scrim" role="dialog" aria-modal="true" aria-labelledby="gm-proc-title" onClick={dismiss}>
        <div className="gm-proc-card" onClick={(e) => e.stopPropagation()}>
          <div ref={artRef} className="gm-proc-art">
            <PartyPopperArt />
          </div>
          <p className="gm-proc-eyebrow">Pro Student Pack</p>
          <h2 id="gm-proc-title" className="gm-proc-title">
            Congratulations, you have been upgraded to <em>Pro</em>!
          </h2>
          <p className="gm-proc-body">
            Your GradeMax Pro Student Pack is active. There&apos;s no question limit in the Worksheet Generator and Test Builder.
          </p>
          <dl className="gm-proc-facts">
            <div>
              <dt>Days left</dt>
              <dd>{daysLeft} {daysLeft === 1 ? "day" : "days"}</dd>
            </div>
            <div>
              <dt>Pro until</dt>
              <dd>{formatDate(proUntil)}</dd>
            </div>
          </dl>
          <button type="button" className="gm-proc-btn" onClick={dismiss} autoFocus>
            Start practising
          </button>
        </div>
      </div>
      <ConfettiBurst originRef={artRef} />
    </>
  )
}
