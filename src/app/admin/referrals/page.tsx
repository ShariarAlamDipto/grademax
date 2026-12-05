"use client"
import { useCallback, useEffect, useState } from "react"

type View = "applications" | "held" | "ambassadors" | "recent" | "totals"
type Person = { email: string | null; full_name: string | null } | null

interface Item {
  id?: string
  user_id?: string
  status?: string
  reason?: string | null
  school?: string
  institution_type?: string
  year_level?: string | null
  social_consent?: boolean
  discord_username?: string | null
  social_mention_ok?: boolean
  ambassador_since?: string | null
  tier_at_signup?: string
  days_awarded?: number
  created_at?: string
  total?: number
  rewarded?: number
  capped?: number
  held?: number
  voided?: number
  days?: number
  person?: Person
  referrer?: Person
  referred?: Person
}

const TABS: Array<{ id: View; label: string }> = [
  { id: "applications", label: "Applications" },
  { id: "held", label: "Held for review" },
  { id: "ambassadors", label: "Ambassadors" },
  { id: "recent", label: "Recent referrals" },
  { id: "totals", label: "Totals per person" },
]

const who = (p: Person | undefined) => (p ? `${p.full_name ?? "(no name)"} · ${p.email ?? "no email"}` : "(deleted account)")

const btn = (danger = false): React.CSSProperties => ({
  padding: "0.3rem 0.7rem", borderRadius: "0.45rem", fontSize: "0.78rem", fontWeight: 600, cursor: "pointer",
  border: `1px solid ${danger ? "rgba(239,68,68,0.5)" : "var(--gm-border-2)"}`, background: "transparent",
  color: danger ? "#ef4444" : "var(--gm-text)",
})

export default function AdminReferralsPage() {
  const [view, setView] = useState<View>("applications")
  const [items, setItems] = useState<Item[]>([])
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)

  const load = useCallback(async () => {
    setLoading(true); setError(null)
    try {
      const res = await fetch(`/api/admin/referrals?view=${view}`, { cache: "no-store" })
      const json = await res.json()
      if (!res.ok) throw new Error(json.error ?? "Failed to load")
      setItems(json.items ?? [])
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load")
    } finally { setLoading(false) }
  }, [view])
  useEffect(() => { load() }, [load])

  async function act(action: string, id: string, confirmText?: string) {
    if (confirmText && !confirm(confirmText)) return
    const note = action.startsWith("reject") || action === "void" ? prompt("Short reason (optional)") ?? undefined : undefined
    const res = await fetch("/api/admin/referrals", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action, id, note: note || undefined }),
    })
    const json = await res.json().catch(() => ({}))
    if (!res.ok) { alert(json.error ?? "Failed"); return }
    load()
  }

  return (
    <div style={{ padding: "2rem", maxWidth: 1100 }}>
      <h1 style={{ fontSize: "1.5rem", fontWeight: 800, color: "var(--gm-text)" }}>Referrals &amp; Ambassadors</h1>
      <p style={{ color: "var(--gm-text-3)", fontSize: "0.875rem", marginBottom: "1rem" }}>
        Held referrals are real signups that tripped a speed check (many from one referrer or one network in 24 hours). Release the genuine ones; reject the farmed ones.
      </p>
      <div style={{ display: "flex", gap: "0.5rem", marginBottom: "1rem", flexWrap: "wrap" }}>
        {TABS.map(t => (
          <button key={t.id} onClick={() => setView(t.id)}
            style={{ ...btn(), background: view === t.id ? "var(--gm-amber)" : "transparent", color: view === t.id ? "#111" : "var(--gm-text)" }}>{t.label}</button>
        ))}
      </div>
      {error && <p style={{ color: "#ef4444" }}>{error}</p>}
      {loading ? <p>Loading…</p> : items.length === 0 ? <p style={{ color: "var(--gm-text-3)" }}>Nothing here.</p> : (
        <div style={{ display: "grid", gap: "0.6rem" }}>
          {items.map(item => (
            <div key={item.id ?? item.user_id} style={{ border: "1px solid var(--gm-border-2)", borderRadius: "0.7rem", padding: "0.9rem 1rem", display: "flex", justifyContent: "space-between", gap: "1rem", flexWrap: "wrap" }}>
              {view === "totals" && (
                <>
                  <div style={{ fontSize: "0.88rem" }}><strong>{who(item.person)}</strong></div>
                  <div style={{ fontSize: "0.85rem", textAlign: "right" }}>
                    <div><strong>{item.total}</strong> valid signups (lifetime)</div>
                    <div style={{ color: "var(--gm-text-3)" }}>
                      {item.rewarded} paid · {item.capped} over a limit (no days) · {item.held} held · {item.voided} reversed · {item.days}d Pro paid
                    </div>
                  </div>
                </>
              )}
              {view === "applications" && (
                <>
                  <div style={{ fontSize: "0.88rem" }}>
                    <strong>{who(item.person)}</strong>
                    <div>{item.institution_type === "coaching" ? "Coaching centre" : "School"}: {item.school}{item.year_level ? ` · ${item.year_level}` : ""} · social mention {item.social_consent ? "OK" : "no"}</div>
                    <div>Discord: <strong>{item.discord_username ?? "(not given)"}</strong> <span style={{ color: "var(--gm-text-3)" }}>· check they are in the server before approving</span></div>
                    <p style={{ color: "var(--gm-text-3)", marginTop: "0.3rem", maxWidth: 640 }}>{(item as Item & { reason?: string }).reason}</p>
                  </div>
                  <div style={{ display: "flex", gap: "0.4rem", alignItems: "flex-start" }}>
                    <button style={btn()} onClick={() => act("approve_application", item.id as string, "Approve this ambassador?")}>Approve</button>
                    <button style={btn(true)} onClick={() => act("reject_application", item.id as string)}>Reject</button>
                  </div>
                </>
              )}
              {view === "ambassadors" && (
                <>
                  <div style={{ fontSize: "0.88rem" }}>
                    <strong>{who(item.person)}</strong>
                    <div>Since {item.ambassador_since ? new Date(item.ambassador_since).toLocaleDateString() : "?"} · {item.status} · social mention {item.social_mention_ok ? "OK" : "no"}</div>
                  </div>
                  <div style={{ display: "flex", gap: "0.4rem", alignItems: "flex-start" }}>
                    {item.status === "active"
                      ? <button style={btn(true)} onClick={() => act("suspend", item.user_id as string, "Pause this ambassador's link?")}>Suspend</button>
                      : <button style={btn()} onClick={() => act("reinstate", item.user_id as string)}>Reinstate</button>}
                    <button style={btn(true)} onClick={() => act("demote", item.user_id as string, "Remove ambassador status?")}>Remove status</button>
                  </div>
                </>
              )}
              {(view === "held" || view === "recent") && (
                <>
                  <div style={{ fontSize: "0.85rem" }}>
                    <div><strong>{item.status}</strong>{item.reason ? ` · ${item.reason}` : ""} · {item.created_at ? new Date(item.created_at).toLocaleString() : ""}{item.days_awarded ? ` · +${item.days_awarded}d` : ""}</div>
                    <div>Referrer: {who(item.referrer)}</div>
                    <div>New student: {who(item.referred)}</div>
                  </div>
                  <div style={{ display: "flex", gap: "0.4rem", alignItems: "flex-start" }}>
                    {item.status === "held" && <>
                      <button style={btn()} onClick={() => act("release", item.id as string)}>Release</button>
                      <button style={btn(true)} onClick={() => act("reject", item.id as string)}>Reject</button>
                    </>}
                    {(item.status === "rewarded" || item.status === "held" || item.status === "capped") && view === "recent" &&
                      <button style={btn(true)} onClick={() => act("void", item.id as string, "Reverse this referral? Its days are taken back from the referrer's Pro time (never below today), even if other packs topped it up since.")}>Void</button>}
                  </div>
                </>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
