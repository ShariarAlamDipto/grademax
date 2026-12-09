"use client"
import Link from "next/link"
import { useCallback, useEffect, useState } from "react"
import AstronomyBadge from "@/components/referrals/AstronomyBadge"
import FriendCodeCard, { type FriendCodeState } from "@/components/referrals/FriendCodeCard"
import { ASTRONOMY_TIERS } from "@/lib/referrals/badges"
import { REFERRAL_DAYS } from "@/lib/referrals/constants"
import type { ReferralBadge } from "@/lib/referrals/badges"
import type { ReferralSummary } from "@/lib/referrals/stats"

// The whole referral setup: link + sharing, stats, astronomy badge, ambassador
// status and recent friends. Used on /referrals and inside the dashboard.

interface ReferralData extends FriendCodeState {
  eligible: boolean
  code?: string
  link?: string
  tier?: "member" | "ambassador"
  suspended?: boolean
  daysPerSignup?: number
  monthlyCap?: number
  maxDaysAhead?: number
  proUntil?: string | null
  summary?: ReferralSummary
  badge?: ReferralBadge
  application?: { status: string; created_at: string } | null
  ambassador?: { since: string | null; perks: { earlyAccess: boolean; certificate: boolean; socialMention: boolean } } | null
}

interface ReferralHubProps {
  /** "page" = /referrals (h1 title); "dashboard" = a section inside the dashboard (h2 title). */
  variant?: "page" | "dashboard"
}

const card: React.CSSProperties = {
  border: "1px solid var(--gm-border-2)", borderRadius: "0.9rem", padding: "1.25rem", background: "var(--gm-surface, transparent)",
}
const muted: React.CSSProperties = { color: "var(--gm-text-3)" }
const shareBtn: React.CSSProperties = {
  padding: "0.55rem 0.95rem", borderRadius: "0.55rem", border: "1px solid var(--gm-border-2)", background: "transparent",
  color: "var(--gm-text)", fontWeight: 600, fontSize: "0.85rem", cursor: "pointer", textDecoration: "none", display: "inline-flex", alignItems: "center",
}

export function shareMessage(link: string): string {
  return `I use GradeMax for free past papers, topic worksheets and test papers. Sign up with a new email through my link and we both get free Pro days: ${link}`
}

export default function ReferralHub({ variant = "page" }: ReferralHubProps) {
  const [data, setData] = useState<ReferralData | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [signedOut, setSignedOut] = useState(false)
  const [copied, setCopied] = useState(false)
  const [canShare, setCanShare] = useState(false)

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/referrals/me", { cache: "no-store" })
      if (res.status === 401) { setSignedOut(true); return }
      const json = await res.json()
      if (!res.ok || !json.success) throw new Error(json.error ?? "Could not load")
      setData(json.data)
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load")
    }
  }, [])
  useEffect(() => { load() }, [load])
  useEffect(() => { setCanShare(typeof navigator !== "undefined" && typeof navigator.share === "function") }, [])

  async function copy(text: string) {
    try { await navigator.clipboard.writeText(text); setCopied(true); setTimeout(() => setCopied(false), 2000) } catch { /* the link stays selectable */ }
  }
  async function nativeShare(link: string) {
    try { await navigator.share({ title: "GradeMax", text: shareMessage(link), url: link }) } catch { /* cancelled */ }
  }

  const Title = variant === "page" ? "h1" : "h2"
  const titleStyle: React.CSSProperties = variant === "page" ? { fontSize: "1.7rem", fontWeight: 800 } : { fontSize: "1.25rem", fontWeight: 800 }

  if (signedOut) {
    return (
      <div>
        <Title style={titleStyle}>Refer &amp; Earn</Title>
        <p style={{ marginTop: "0.75rem" }}>
          <Link href="/login?next=/referrals" style={{ textDecoration: "underline" }}>Sign in</Link> to get your personal link.
        </p>
      </div>
    )
  }
  if (error) {
    return (
      <div>
        <p role="alert">{error}</p>
        <button onClick={() => { setError(null); load() }} style={{ ...shareBtn, marginTop: "0.8rem" }}>Try again</button>
      </div>
    )
  }
  if (!data) return <p role="status">Loading your referral link…</p>
  if (!data.eligible || !data.summary || !data.badge) {
    return variant === "page" ? <p>Referral rewards are for student accounts.</p> : null
  }

  const { summary, badge } = data
  const link = data.link as string
  const isAmbassador = data.tier === "ambassador"
  const capLeft = Math.max(0, summary.monthlyCap - summary.rewardedThisMonth)
  const encoded = encodeURIComponent(shareMessage(link))

  return (
    <div style={{ display: "grid", gap: "1.25rem" }}>
      <div>
        <Title style={titleStyle}>
          Refer &amp; Earn {isAmbassador && <span style={{ fontSize: "0.9rem", color: "var(--gm-amber)" }}>· Campus Ambassador</span>}
        </Title>
        <p style={{ ...muted, marginTop: "0.35rem" }}>
          You get <strong>{data.daysPerSignup} days</strong> of unrestricted Pro for every friend who signs up with a
          new, confirmed email through your link. Your friend gets <strong>{data.friendBonusDays} extra days</strong> on top of
          their welcome pack, so you both win.
        </p>
      </div>

      <FriendCodeCard state={data} onClaimed={load} />

      {data.suspended && (
        <div style={{ ...card, borderColor: "rgba(239,68,68,0.5)" }}>Your referral link is paused. Please contact us if you think this is a mistake.</div>
      )}

      <section style={card}>
        <p style={{ fontSize: "0.8rem", ...muted, marginBottom: "0.5rem" }}>Your link</p>
        <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
          <input readOnly value={link} aria-label="Your referral link" onFocus={e => e.currentTarget.select()}
            style={{ flex: "1 1 260px", padding: "0.65rem 0.8rem", borderRadius: "0.55rem", border: "1px solid var(--gm-border-2)", background: "var(--gm-bg)", color: "var(--gm-text)" }} />
          <button onClick={() => copy(link)}
            style={{ padding: "0.65rem 1.2rem", borderRadius: "0.55rem", border: "none", fontWeight: 700, background: "var(--gm-amber)", color: "#111", cursor: "pointer" }}>
            {copied ? "Copied" : "Copy link"}
          </button>
          <span role="status" aria-live="polite" style={{ position: "absolute", width: 1, height: 1, overflow: "hidden", clip: "rect(0 0 0 0)" }}>
            {copied ? "Link copied to the clipboard" : ""}
          </span>
        </div>
        <p style={{ fontSize: "0.8rem", ...muted, margin: "0.9rem 0 0.45rem" }}>Send it to your friends</p>
        <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
          {canShare && <button onClick={() => nativeShare(link)} style={shareBtn}>Share…</button>}
          <a href={`https://wa.me/?text=${encoded}`} target="_blank" rel="noopener noreferrer" style={shareBtn}>WhatsApp</a>
          <a href={`https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(link)}`} target="_blank" rel="noopener noreferrer" style={shareBtn}>Facebook</a>
          <a href={`https://t.me/share/url?url=${encodeURIComponent(link)}&text=${encodeURIComponent(shareMessage("").trim())}`} target="_blank" rel="noopener noreferrer" style={shareBtn}>Telegram</a>
          <a href={`mailto:?subject=${encodeURIComponent("Free past papers on GradeMax")}&body=${encoded}`} style={shareBtn}>Email</a>
          <button onClick={() => copy(shareMessage(link))} style={shareBtn}>Copy message</button>
        </div>
        <p style={{ fontSize: "0.78rem", ...muted, marginTop: "0.7rem" }}>
          Code <strong>{data.code}</strong>. Only brand-new accounts with a new email count; a second email of your own does not.
        </p>
      </section>

      <section style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))", gap: "0.9rem" }}>
        <Stat label="Friends who joined" value={summary.qualified} />
        <Stat label="Pro days earned" value={summary.daysEarned} />
        <Stat label="Rewards this month" value={`${summary.rewardedThisMonth} / ${summary.monthlyCap}`} note={`${capLeft} left`} />
        <Stat label="Under review" value={summary.underReview} note="We check unusual activity" />
      </section>
      <p style={{ fontSize: "0.78rem", ...muted, marginTop: "-0.5rem" }}>
        Your Pro time can never run more than {data.maxDaysAhead} days ahead. Friends who join after that, or after the
        monthly limit, still count towards your badge but add no days.
      </p>

      <section style={card}>
        <h3 style={{ fontSize: "1.05rem", fontWeight: 700, marginBottom: "0.8rem" }}>Your badge</h3>
        <div style={{ display: "flex", gap: "1rem", alignItems: "center", flexWrap: "wrap" }}>
          {badge.tier ? <AstronomyBadge glyph={badge.tier.glyph} label={badge.tier.name} size={84} /> : <AstronomyBadge glyph="comet" label="Comet" size={84} locked />}
          <div>
            <p style={{ fontWeight: 700 }}>{badge.tier ? badge.tier.name : "No badge yet"}</p>
            <p style={{ fontSize: "0.85rem", ...muted }}>
              {badge.next ? `${badge.next.threshold - badge.count} more friend${badge.next.threshold - badge.count === 1 ? "" : "s"} for ${badge.next.name}` : "You reached the top: Galaxy."}
            </p>
          </div>
        </div>
        <div style={{ display: "flex", gap: "0.6rem", marginTop: "1rem", flexWrap: "wrap" }}>
          {ASTRONOMY_TIERS.map(t => (
            <div key={t.name} style={{ textAlign: "center", fontSize: "0.7rem" }}>
              <AstronomyBadge glyph={t.glyph} label={t.name} size={44} locked={badge.count < t.threshold} />
              <div>{t.name}</div><div style={muted}>{t.threshold}</div>
            </div>
          ))}
        </div>
      </section>

      <section style={card}>
        <h3 style={{ fontSize: "1.05rem", fontWeight: 700, marginBottom: "0.5rem" }}>Campus Ambassador</h3>
        {isAmbassador ? (
          <>
            <p>You are a Campus Ambassador: <strong>{REFERRAL_DAYS.ambassador} days</strong> per friend, a higher monthly limit, early access to new tools,
              {data.ambassador?.perks.socialMention ? " a mention on our social pages," : ""} and a certificate.</p>
            <p style={{ marginTop: "0.7rem" }}><Link href="/referrals/certificate" style={{ textDecoration: "underline" }}>View and print your certificate</Link></p>
          </>
        ) : data.application?.status === "pending" ? (
          <p>Your application is waiting for review. Thank you!</p>
        ) : (
          <>
            <p>Ambassadors earn {REFERRAL_DAYS.ambassador} days per friend (instead of {REFERRAL_DAYS.member}), a higher monthly limit, a certificate, early access to new tools,
              a place in our Discord ambassador community and, if they agree, a mention on our social pages.</p>
            {data.application?.status === "rejected" && <p style={{ ...muted, marginTop: "0.4rem" }}>Your last application was not accepted. You can apply again with more detail.</p>}
            <p style={{ marginTop: "0.7rem" }}><Link href="/ambassador" style={{ textDecoration: "underline", fontWeight: 700 }}>Apply to be a GradeMax Campus Ambassador</Link></p>
          </>
        )}
      </section>

      <section style={card}>
        <h3 style={{ fontSize: "1.05rem", fontWeight: 700, marginBottom: "0.6rem" }}>Recent friends</h3>
        {summary.recent.length === 0 ? <p style={muted}>Nobody yet. Share your link!</p> : (
          <ul style={{ listStyle: "none", padding: 0, margin: 0, display: "grid", gap: "0.4rem" }}>
            {summary.recent.map(r => (
              <li key={`${r.label}-${r.at}`} style={{ display: "flex", justifyContent: "space-between", fontSize: "0.88rem" }}>
                <span>{r.label} · {new Date(r.at).toLocaleDateString()}</span>
                <span>{r.statusLabel}{r.days ? ` · +${r.days}d` : ""}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  )
}

function Stat({ label, value, note }: { label: string; value: string | number; note?: string }) {
  return (
    <div style={card}>
      <p style={{ fontSize: "0.78rem", ...muted }}>{label}</p>
      <p style={{ fontSize: "1.6rem", fontWeight: 800 }}>{value}</p>
      {note && <p style={{ fontSize: "0.72rem", ...muted }}>{note}</p>}
    </div>
  )
}
