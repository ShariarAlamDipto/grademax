"use client"
import Link from "next/link"
import { useState, type FormEvent } from "react"
import { DISCORD_INVITE_URL, normalizeDiscordUsername } from "@/lib/referrals/discord"

const inputBase: React.CSSProperties = {
  width: "100%", padding: "0.7rem 0.9rem", fontSize: "0.9rem", background: "var(--gm-bg)", color: "var(--gm-text)",
  border: "1px solid var(--gm-border-2)", borderRadius: "0.6rem", outline: "none", fontFamily: "inherit",
}
const step: React.CSSProperties = { fontSize: "0.78rem", fontWeight: 700, letterSpacing: "0.06em", textTransform: "uppercase", color: "var(--gm-amber)" }

/** The Campus Ambassador application. Step 1 is joining the GradeMax Discord (required). */
export default function AmbassadorApply() {
  const [institutionType, setInstitutionType] = useState<"" | "school" | "coaching">("")
  const [school, setSchool] = useState("")
  const [yearLevel, setYearLevel] = useState("")
  const [reason, setReason] = useState("")
  const [discord, setDiscord] = useState("")
  const [joinedDiscord, setJoinedDiscord] = useState(false)
  const [socialConsent, setSocialConsent] = useState(false)
  const [status, setStatus] = useState<"idle" | "sending" | "success" | "error" | "signin">("idle")
  const [message, setMessage] = useState<string | null>(null)

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (status === "sending") return
    if (!normalizeDiscordUsername(discord)) {
      setStatus("error"); setMessage("Please enter your Discord username, for example sam_khan."); return
    }
    if (!institutionType) {
      setStatus("error"); setMessage("Please choose whether you are from a school or a coaching centre."); return
    }
    if (!joinedDiscord) {
      setStatus("error"); setMessage("Please join the GradeMax Discord server first, then tick the box."); return
    }
    setStatus("sending"); setMessage(null)
    try {
      const res = await fetch("/api/referrals/apply", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ institutionType, school, yearLevel, reason, socialConsent, discordUsername: discord, joinedDiscord }),
      })
      if (res.status === 401) { setStatus("signin"); return }
      const json = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(json.error ?? "Something went wrong")
      setStatus("success")
    } catch (err) {
      setStatus("error"); setMessage(err instanceof Error ? err.message : "Something went wrong")
    }
  }

  if (status === "success") {
    return (
      <p style={{ color: "#22c55e" }}>
        Thank you! Your application has been received. Stay in the Discord server: we check that you are there before
        approving. You will see the result in the <Link href="/dashboard#refer" style={{ textDecoration: "underline" }}>Refer &amp; Earn</Link> section of your dashboard.
      </p>
    )
  }
  if (status === "signin") {
    return <p>Please <Link href="/login?next=/ambassador%23apply" style={{ textDecoration: "underline" }}>sign in</Link> to apply.</p>
  }

  return (
    <form onSubmit={submit} style={{ display: "flex", flexDirection: "column", gap: "0.9rem" }}>
      <div style={{ display: "grid", gap: "0.5rem" }}>
        <span style={step}>Step 1 · Join our Discord (required)</span>
        <p style={{ fontSize: "0.88rem", color: "var(--gm-text-3)" }}>
          Ambassadors get their updates, early-access invites and help in the GradeMax Discord.
        </p>
        <a href={DISCORD_INVITE_URL} target="_blank" rel="noopener noreferrer"
          style={{ alignSelf: "flex-start", padding: "0.55rem 1.1rem", borderRadius: "0.6rem", fontWeight: 700, fontSize: "0.88rem", color: "#fff", background: "#5865F2", textDecoration: "none" }}>
          Join the GradeMax Discord
        </a>
        <input aria-label="Your Discord username" value={discord} onChange={e => setDiscord(e.target.value)} required maxLength={40}
          placeholder="Your Discord username (for example sam_khan)" autoComplete="off" spellCheck={false} style={inputBase} />
        <label style={{ display: "flex", gap: "0.5rem", fontSize: "0.85rem", alignItems: "flex-start" }}>
          <input type="checkbox" checked={joinedDiscord} onChange={e => setJoinedDiscord(e.target.checked)} required style={{ marginTop: "0.2rem" }} />
          <span>I have joined the GradeMax Discord server with this username.</span>
        </label>
      </div>

      <div style={{ display: "grid", gap: "0.5rem" }}>
        <span style={step}>Step 2 · Your school or coaching centre (required)</span>
        <fieldset style={{ border: "none", padding: 0, margin: 0, display: "flex", gap: "1.2rem", flexWrap: "wrap", fontSize: "0.88rem" }}>
          <legend style={{ fontSize: "0.85rem", color: "var(--gm-text-3)", marginBottom: "0.4rem" }}>Ambassadors represent a school or a coaching centre. Which are you from?</legend>
          {(["school", "coaching"] as const).map(t => (
            <label key={t} style={{ display: "flex", gap: "0.45rem", alignItems: "center", cursor: "pointer" }}>
              <input type="radio" name="institution-type" value={t} checked={institutionType === t} onChange={() => setInstitutionType(t)} required />
              {t === "school" ? "A school" : "A coaching centre"}
            </label>
          ))}
        </fieldset>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: "0.8rem" }}>
          <input aria-label={institutionType === "coaching" ? "Name of your coaching centre" : "Name of your school"} value={school} onChange={e => setSchool(e.target.value)}
            placeholder={institutionType === "coaching" ? "Name of your coaching centre" : institutionType === "school" ? "Name of your school" : "Name of your school or coaching centre"}
            required minLength={2} maxLength={120} style={inputBase} />
          <input aria-label="Year or grade (optional)" value={yearLevel} onChange={e => setYearLevel(e.target.value)} placeholder="Year / grade (optional)" maxLength={60} style={inputBase} />
        </div>
        <textarea aria-label="Why would you be a good ambassador?" value={reason} onChange={e => setReason(e.target.value)} required minLength={20} maxLength={1000} rows={4}
          placeholder="Why would you be a good ambassador? How will you reach other students?" style={{ ...inputBase, resize: "vertical" }} />
        <label style={{ display: "flex", gap: "0.5rem", fontSize: "0.82rem", alignItems: "flex-start" }}>
          <input type="checkbox" checked={socialConsent} onChange={e => setSocialConsent(e.target.checked)} style={{ marginTop: "0.2rem" }} />
          <span>It is fine to mention my first name and school on GradeMax&apos;s social media if I become an ambassador. (Optional; you can change your mind later.)</span>
        </label>
      </div>

      {status === "error" && <p role="alert" style={{ color: "#ef4444", fontSize: "0.85rem" }}>{message}</p>}
      <button type="submit" disabled={status === "sending"}
        style={{ alignSelf: "flex-start", padding: "0.7rem 1.6rem", fontWeight: 700, color: "#111", background: "var(--gm-amber)", border: "none", borderRadius: "0.6rem", cursor: status === "sending" ? "not-allowed" : "pointer", opacity: status === "sending" ? 0.6 : 1 }}>
        {status === "sending" ? "Sending…" : "Apply to be a GradeMax Campus Ambassador"}
      </button>
    </form>
  )
}
