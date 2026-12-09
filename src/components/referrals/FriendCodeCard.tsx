"use client"
import { useState } from "react"

// The student's own side of a referral: "you joined through a friend" or, in
// the first 7 days, a box to type the code of the friend who sent them.

export interface FriendCodeState {
  joined?: { status: string; friendDays: number } | null
  canClaim?: boolean
  claimPending?: boolean
  friendBonusDays?: number
}

interface FriendCodeCardProps {
  state: FriendCodeState
  /** Reload the referral data after a code was added. */
  onClaimed: () => void
}

const card: React.CSSProperties = {
  border: "1px solid var(--gm-border-2)", borderRadius: "0.9rem", padding: "1.25rem", background: "var(--gm-surface, transparent)",
}
const muted: React.CSSProperties = { color: "var(--gm-text-3)" }

export default function FriendCodeCard({ state, onClaimed }: FriendCodeCardProps) {
  const [code, setCode] = useState("")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState<string | null>(null)
  const bonus = state.friendBonusDays ?? 0

  if (state.joined) {
    const { status, friendDays } = state.joined
    if (status === "rejected" || status === "voided") return null
    return (
      <section style={card} aria-label="Joined through a friend">
        <p style={{ fontWeight: 700 }}>You joined through a friend</p>
        <p style={{ ...muted, fontSize: "0.9rem", marginTop: "0.3rem" }}>
          {status === "held"
            ? `We check some invites by hand. Your ${bonus} bonus days arrive once it is approved.`
            : friendDays > 0
              ? `You got ${friendDays} extra day${friendDays === 1 ? "" : "s"} of Pro, and your friend was rewarded too.`
              : "Your friend was thanked for inviting you."}
        </p>
      </section>
    )
  }

  if (done || state.claimPending) {
    return (
      <section style={card} aria-label="Friend's code">
        <p role="status">{done ?? "We saved your friend's code. It will be counted the next time you sign in."}</p>
      </section>
    )
  }

  if (!state.canClaim) return null

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setError(null)
    setBusy(true)
    try {
      const res = await fetch("/api/referrals/claim", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code }),
      })
      const json = await res.json().catch(() => null)
      if (!res.ok || !json?.success) {
        setError(json?.error ?? "We couldn't add the code just now. Please try again in a moment.")
        return
      }
      setDone(json.data?.message ?? "Done! Your friend's code is added.")
      onClaimed()
    } catch {
      setError("We couldn't reach GradeMax. Check your connection and try again.")
    } finally {
      setBusy(false)
    }
  }

  return (
    <section style={card} aria-label="Add a friend's code">
      <p style={{ fontWeight: 700 }}>Did a friend invite you?</p>
      <p style={{ ...muted, fontSize: "0.9rem", margin: "0.3rem 0 0.8rem" }}>
        Enter their code to get {bonus} extra days of Pro. Your friend earns days too. You can do this in your first 7 days.
      </p>
      <form onSubmit={submit} style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
        <label htmlFor="friend-code" style={{ position: "absolute", width: 1, height: 1, overflow: "hidden", clip: "rect(0 0 0 0)" }}>
          Friend&apos;s referral code
        </label>
        <input
          id="friend-code"
          value={code}
          onChange={e => setCode(e.target.value.toUpperCase())}
          placeholder="8 letters and numbers"
          maxLength={32}
          autoComplete="off"
          spellCheck={false}
          required
          style={{ flex: "1 1 180px", padding: "0.65rem 0.8rem", borderRadius: "0.55rem", border: "1px solid var(--gm-border-2)", background: "var(--gm-bg)", color: "var(--gm-text)", letterSpacing: "0.08em" }}
        />
        <button type="submit" disabled={busy || code.trim().length === 0}
          style={{ padding: "0.65rem 1.2rem", borderRadius: "0.55rem", border: "none", fontWeight: 700, background: "var(--gm-amber)", color: "#111", cursor: busy ? "wait" : "pointer", opacity: busy ? 0.7 : 1 }}>
          {busy ? "Adding…" : "Add code"}
        </button>
      </form>
      {error && <p role="alert" style={{ color: "#ef4444", fontSize: "0.85rem", marginTop: "0.6rem" }}>{error}</p>}
    </section>
  )
}
