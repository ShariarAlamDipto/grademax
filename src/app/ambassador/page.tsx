import Link from "next/link"
import { publicPageMetadata } from "@/lib/metadata"
import AstronomyBadge from "@/components/referrals/AstronomyBadge"
import AmbassadorApply from "@/components/referrals/AmbassadorApply"
import { ASTRONOMY_TIERS } from "@/lib/referrals/badges"
import { DISCORD_INVITE_URL } from "@/lib/referrals/discord"
import { MAX_DAYS_AHEAD, MONTHLY_CAP, REFERRAL_DAYS, VELOCITY_PER_REFERRER } from "@/lib/referrals/constants"

export const metadata = publicPageMetadata({
  path: "/ambassador",
  title: "GradeMax Campus Ambassador Program",
  description:
    "Become a GradeMax Campus Ambassador: earn 3 free Pro days for every friend who joins, astronomy badges, early access to new tools, a certificate and a place in our Discord ambassador community.",
})

const wrap: React.CSSProperties = { maxWidth: 920, margin: "0 auto", padding: "2.5rem 1rem 4rem", display: "grid", gap: "1.5rem" }
const card: React.CSSProperties = {
  background: "var(--gm-card-bg, var(--gm-surface))", border: "1px solid var(--gm-border-2)", borderRadius: "1.1rem", padding: "1.5rem",
}
const muted: React.CSSProperties = { color: "var(--gm-text-3)" }
const h2: React.CSSProperties = { fontSize: "1.3rem", fontWeight: 800, marginBottom: "0.8rem" }

interface Perk {
  title: string
  body: React.ReactNode
}

const PERKS: Perk[] = [
  {
    title: `${REFERRAL_DAYS.ambassador} Pro days per friend`,
    body: <>Everyone earns {REFERRAL_DAYS.member} days of unrestricted Pro for each friend who signs up with a new email. Ambassadors earn {REFERRAL_DAYS.ambassador}.</>,
  },
  {
    title: "Higher limits",
    body: <>Up to {MONTHLY_CAP.ambassador} rewarded friends a month (members: {MONTHLY_CAP.member}), and up to {VELOCITY_PER_REFERRER.ambassador} sign-ups in a day before anything waits for review (members: {VELOCITY_PER_REFERRER.member}), so a whole class can join after your announcement.</>,
  },
  {
    title: "Early access to new tools",
    body: <>Try new GradeMax tools before everyone else and tell us what to fix. Coming up: automatic marking of your written answers (Physics first), school squads and leaderboards, and flashcards for more subjects. Invites are posted in the ambassador channel on Discord.</>,
  },
  {
    title: "Astronomy badges",
    body: <>Climb from Comet to Galaxy as your friends join. Your badge shows on your dashboard.</>,
  },
  {
    title: "Certificate",
    body: <>A printable GradeMax Campus Ambassador certificate with your name and your school or coaching centre, for your CV or university application.</>,
  },
  {
    title: "A mention on our socials",
    body: <>If you agree, we feature ambassadors by first name and school on GradeMax&apos;s Instagram and Facebook. Always your choice.</>,
  },
]

const STEPS = [
  <>Join the <a href={DISCORD_INVITE_URL} target="_blank" rel="noopener noreferrer" style={{ textDecoration: "underline" }}>GradeMax Discord</a> (required).</>,
  <>Fill in the application below with your Discord username and your school or coaching centre.</>,
  <>We review it and check you are in the Discord server.</>,
  <>Once approved, your link earns {REFERRAL_DAYS.ambassador} days per friend and the perks switch on.</>,
]

const RULES = [
  "You need a GradeMax student account.",
  "You must be a student at a school or a coaching centre, and you represent it as its ambassador.",
  "Join the GradeMax Discord and stay in it while you are an ambassador.",
  "Share your link honestly: with classmates, study groups and your own social media.",
  "No fake or second accounts, no paying for sign-ups, no spamming groups that are not yours.",
  "Every referral is checked. Breaking the rules pauses your link and takes back the days.",
]

export default function AmbassadorPage() {
  return (
    <main style={wrap}>
      <header style={{ display: "grid", gap: "0.7rem" }}>
        <p style={{ fontSize: "0.78rem", fontWeight: 700, letterSpacing: "0.12em", textTransform: "uppercase", color: "var(--gm-amber)" }}>
          Campus Ambassador Program
        </p>
        <h1 style={{ fontSize: "clamp(1.8rem, 4vw, 2.6rem)", fontWeight: 800, lineHeight: 1.15 }}>
          Bring your classmates to GradeMax. Earn Pro, badges and early access.
        </h1>
        <p style={{ ...muted, fontSize: "1rem", maxWidth: 680 }}>
          GradeMax Campus Ambassadors represent their school or coaching centre and share free past papers, worksheets
          and test papers with the students there. In return
          they get more Pro time, first look at new tools and a place in our ambassador community on Discord.
        </p>
        <div style={{ display: "flex", gap: "0.6rem", flexWrap: "wrap", marginTop: "0.3rem" }}>
          <a href="#apply" style={{ padding: "0.7rem 1.4rem", borderRadius: "0.6rem", fontWeight: 700, background: "var(--gm-amber)", color: "#111", textDecoration: "none" }}>
            Apply to be a GradeMax Campus Ambassador
          </a>
          <a href={DISCORD_INVITE_URL} target="_blank" rel="noopener noreferrer"
            style={{ padding: "0.7rem 1.2rem", borderRadius: "0.6rem", fontWeight: 700, background: "#5865F2", color: "#fff", textDecoration: "none" }}>
            Join our Discord
          </a>
        </div>
      </header>

      <section>
        <h2 style={h2}>What ambassadors get</h2>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(250px, 1fr))", gap: "0.9rem" }}>
          {PERKS.map(p => (
            <div key={p.title} style={card}>
              <h3 style={{ fontSize: "1rem", fontWeight: 700, marginBottom: "0.4rem" }}>{p.title}</h3>
              <p style={{ ...muted, fontSize: "0.9rem", lineHeight: 1.55 }}>{p.body}</p>
            </div>
          ))}
        </div>
        <p style={{ ...muted, fontSize: "0.8rem", marginTop: "0.7rem" }}>
          Pro time never runs more than {MAX_DAYS_AHEAD} days ahead. Friends who join after that still count towards your badge.
        </p>
      </section>

      <section style={card}>
        <h2 style={h2}>The badge ladder</h2>
        <div style={{ display: "flex", gap: "1rem", flexWrap: "wrap" }}>
          {ASTRONOMY_TIERS.map(t => (
            <div key={t.name} style={{ textAlign: "center", fontSize: "0.8rem", minWidth: 70 }}>
              <AstronomyBadge glyph={t.glyph} label={t.name} size={56} />
              <div style={{ fontWeight: 700, marginTop: "0.3rem" }}>{t.name}</div>
              <div style={muted}>{t.threshold} {t.threshold === 1 ? "friend" : "friends"}</div>
            </div>
          ))}
        </div>
      </section>

      <section style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(280px, 1fr))", gap: "0.9rem" }}>
        <div style={card}>
          <h2 style={h2}>How to join</h2>
          <ol style={{ paddingLeft: "1.2rem", display: "grid", gap: "0.5rem", fontSize: "0.92rem" }}>
            {STEPS.map((s, i) => <li key={i}>{s}</li>)}
          </ol>
        </div>
        <div style={card}>
          <h2 style={h2}>The rules</h2>
          <ul style={{ paddingLeft: "1.2rem", display: "grid", gap: "0.5rem", fontSize: "0.92rem" }}>
            {RULES.map(r => <li key={r}>{r}</li>)}
          </ul>
        </div>
      </section>

      <section id="apply" style={{ ...card, scrollMarginTop: "5rem" }}>
        <h2 style={h2}>Apply to be a GradeMax Campus Ambassador</h2>
        <AmbassadorApply />
        <p style={{ ...muted, fontSize: "0.8rem", marginTop: "1rem" }}>
          Not ready to apply? Every student already has a referral link worth {REFERRAL_DAYS.member} days per friend in the{" "}
          <Link href="/dashboard#refer" style={{ textDecoration: "underline" }}>Refer &amp; Earn</Link> section of the dashboard.
        </p>
      </section>
    </main>
  )
}
