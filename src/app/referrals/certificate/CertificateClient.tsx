"use client"
import { useEffect, useState } from "react"
import AstronomyBadge from "@/components/referrals/AstronomyBadge"
import type { ReferralBadge } from "@/lib/referrals/badges"

interface CertificateData {
  tier?: string
  badge?: ReferralBadge
  ambassador?: { since: string | null; name: string | null; institution?: { name: string; type: "school" | "coaching" } | null } | null
}

export default function CertificateClient() {
  const [data, setData] = useState<CertificateData | null>(null)
  const [message, setMessage] = useState("Loading…")

  useEffect(() => {
    fetch("/api/referrals/me", { cache: "no-store" })
      .then(async res => {
        if (res.status === 401) { setMessage("Please sign in to see your certificate."); return }
        const json = await res.json()
        if (!res.ok || !json.success) throw new Error(json.error ?? "Could not load")
        if (json.data?.tier !== "ambassador") { setMessage("Certificates are for Campus Ambassadors."); return }
        setData(json.data)
      })
      .catch(e => setMessage(e instanceof Error ? e.message : "Could not load"))
  }, [])

  if (!data) return <main style={{ maxWidth: 720, margin: "3rem auto", padding: "0 1rem" }}><p>{message}</p></main>

  const name = data.ambassador?.name?.trim() || "GradeMax Student"
  const since = data.ambassador?.since ? new Date(data.ambassador.since).toLocaleDateString(undefined, { year: "numeric", month: "long", day: "numeric" }) : ""

  return (
    <main style={{ maxWidth: 820, margin: "2rem auto", padding: "0 1rem" }}>
      <style>{`@media print { nav, header, footer, .no-print { display: none !important; } body { background: #fff !important; } }`}</style>
      <div style={{ border: "6px double #b45309", padding: "2.5rem 2rem", textAlign: "center", background: "#fffbeb", color: "#1c1917", borderRadius: 8 }}>
        <p style={{ letterSpacing: "0.3em", fontSize: "0.8rem", color: "#92400e" }}>GRADEMAX</p>
        <h1 style={{ fontSize: "2rem", fontWeight: 800, margin: "0.6rem 0" }}>Certificate of Recognition</h1>
        <p>This certifies that</p>
        <p style={{ fontSize: "1.8rem", fontWeight: 700, margin: "0.6rem 0", fontFamily: "Georgia, serif" }}>{name}</p>
        <p>is a <strong>Campus Ambassador</strong> of GradeMax{since ? `, since ${since}` : ""}, helping fellow students find free past papers and practice tools.</p>
        {data.ambassador?.institution && (
          <p style={{ marginTop: "0.4rem" }}>
            Representing <strong>{data.ambassador.institution.name}</strong>
            {data.ambassador.institution.type === "coaching" ? " (coaching centre)" : ""}
          </p>
        )}
        {data.badge?.tier && (
          <div style={{ display: "flex", justifyContent: "center", alignItems: "center", gap: "0.6rem", marginTop: "1.2rem" }}>
            <AstronomyBadge glyph={data.badge.tier.glyph} size={64} />
            <span style={{ fontWeight: 700 }}>{data.badge.tier.name} badge</span>
          </div>
        )}
      </div>
      <p className="no-print" style={{ textAlign: "center", marginTop: "1rem" }}>
        <button onClick={() => window.print()} style={{ padding: "0.65rem 1.4rem", borderRadius: "0.55rem", border: "none", fontWeight: 700, background: "var(--gm-amber)", color: "#111", cursor: "pointer" }}>
          Print or save as PDF
        </button>
      </p>
    </main>
  )
}
