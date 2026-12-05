import Link from "next/link"
import type { ProDaysBar } from "@/lib/proDaysBar"
import { MAX_DAYS_AHEAD } from "@/lib/referrals/constants"

interface ProDaysPanelProps {
  bar: ProDaysBar
}

/** Dashboard panel: Pro days left as a progress bar (server component). */
export default function ProDaysPanel({ bar }: ProDaysPanelProps) {
  if (bar.kind === "unlimited") {
    return (
      <section className="db-panel db-pro">
        <h2>Pro access</h2>
        <p className="db-pro-note">Unlimited: your account type has no question limit.</p>
      </section>
    )
  }

  if (bar.kind === "none") {
    return (
      <section className="db-panel db-pro">
        <h2>Pro days left</h2>
        <div className="db-pro-track" role="progressbar" aria-label="Pro days left" aria-valuemin={0} aria-valuemax={MAX_DAYS_AHEAD} aria-valuenow={0}>
          <div className="db-pro-fill" style={{ width: "0%" }} />
        </div>
        <p className="db-pro-note">No Pro days right now. Invite friends to earn free days.</p>
        <Link href="#refer" className="db-btn db-pro-cta">Refer &amp; earn</Link>
      </section>
    )
  }

  return (
    <section className="db-panel db-pro">
      <h2>Pro days left</h2>
      <p className="db-pro-count">
        <strong>{bar.daysLeft}</strong> {bar.daysLeft === 1 ? "day" : "days"}
        <span> of {bar.maxDays} max</span>
      </p>
      <div
        className={`db-pro-track${bar.low ? " is-low" : ""}`}
        role="progressbar"
        aria-label="Pro days left"
        aria-valuemin={0}
        aria-valuemax={bar.maxDays}
        aria-valuenow={bar.daysLeft}
        aria-valuetext={`${bar.daysLeft} days left, ends ${bar.endsOn}`}
      >
        <div className="db-pro-fill" style={{ width: `${bar.percent}%` }} />
      </div>
      <p className="db-pro-note">
        {bar.low ? "Ending soon: " : "Ends "}{bar.endsOn}. <Link href="#refer">Invite friends</Link> to add more days.
      </p>
    </section>
  )
}
