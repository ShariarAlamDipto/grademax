"use client"
import Link from "next/link"
import { useAuth } from "@/context/AuthContext"
import { proDaysLeft } from "@/lib/toolLimits"
import type { QuestionLimitState } from "@/lib/useQuestionLimit"
import { REFERRAL_DAYS } from "@/lib/referrals/constants"

interface ReferProNudgeProps {
  /** The page's own useQuestionLimit() result, so the limit is fetched once. */
  access: QuestionLimitState
  className?: string
}

const REFER_HREF = "/dashboard#refer"

// Theme variables, so it reads in light and dark mode (tool pages flip their gray classes in light mode).
const box: React.CSSProperties = {
  border: "1px solid color-mix(in srgb, var(--gm-amber) 45%, transparent)",
  background: "color-mix(in srgb, var(--gm-amber) 10%, transparent)",
}

/**
 * "Refer a friend to get Pro access" for the Worksheet Generator and Test Builder.
 * Students on the question limit get the full message; Pro students get a short
 * reminder of their days. Signed-out visitors, teachers and admins see nothing.
 */
export default function ReferProNudge({ access, className = "" }: ReferProNudgeProps) {
  const { user, isTeacher, isAdmin } = useAuth()
  if (!user || isTeacher || isAdmin || !access.loaded) return null

  if (access.limit === null) {
    const days = proDaysLeft(access.proUntil)
    if (days <= 0) return null
    return (
      <p className={`rounded-lg px-3 py-2 text-xs ${className}`} style={{ ...box, color: "var(--gm-text-2, var(--gm-text))" }}>
        Pro active: {days} {days === 1 ? "day" : "days"} left.{" "}
        <Link href={REFER_HREF} className="font-semibold underline" style={{ color: "var(--gm-amber)" }}>Refer a friend</Link> to add more.
      </p>
    )
  }

  return (
    <div
      role="note"
      className={`flex flex-col gap-2 rounded-xl px-4 py-3 sm:flex-row sm:items-center sm:justify-between ${className}`}
      style={box}
    >
      <div className="text-sm">
        <p className="font-bold" style={{ color: "var(--gm-amber)" }}>Refer a friend to get Pro access</p>
        <p className="text-xs" style={{ color: "var(--gm-text-3)" }}>
          You get {REFERRAL_DAYS.member} days of Pro (no question limit) for every friend who signs up with a new email
          through your link.
        </p>
      </div>
      <Link
        href={REFER_HREF}
        className="shrink-0 rounded-lg px-4 py-2 text-center text-sm font-bold transition-opacity hover:opacity-90"
        style={{ background: "var(--gm-amber)", color: "#111" }}
      >
        Refer a friend
      </Link>
    </div>
  )
}
