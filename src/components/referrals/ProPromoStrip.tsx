"use client"
import Link from "next/link"
import { usePathname } from "next/navigation"
import { useAuth } from "@/context/AuthContext"
import { useQuestionLimit } from "@/lib/useQuestionLimit"
import { proPromo } from "@/lib/referrals/promo"
import "@/components/tools-banner.css"

const REFER_HREF = "/dashboard#refer"

/**
 * The free-Pro promotion, directly under the navbar on the Worksheet Generator
 * and the Test Builder (rendered by their layout.tsx). Visitors: Pro is free
 * when you sign up, and more through referrals. Students on the question limit:
 * refer a friend. Pro students: days left. Teachers and admins see nothing.
 */
export default function ProPromoStrip() {
  const { user, loading, isTeacher, isAdmin } = useAuth()
  const access = useQuestionLimit()
  const pathname = usePathname() || "/generate"
  const promo = proPromo({
    authLoading: loading,
    limitLoaded: access.loaded,
    signedIn: !!user,
    isTeacher,
    isAdmin,
    limit: access.limit,
    proUntil: access.proUntil,
  })
  if (!promo) return null

  if (promo.kind === "visitor") {
    return (
      <aside className="tb-strip" aria-label="Free Pro">
        <p>
          <b>Get Pro free.</b> Sign up and get {promo.welcomeDays} days of Pro with no question limit, then{" "}
          {promo.referralDays} more days for every friend who joins with your link.
        </p>
        <div className="tb-strip-links">
          <Link href={`/login?mode=signup&next=${encodeURIComponent(pathname)}`} className="tb-strip-main">Sign up free</Link>
          <Link href="/referrals">How it works</Link>
        </div>
      </aside>
    )
  }

  if (promo.kind === "pro") {
    return (
      <aside className="tb-strip" aria-label="Your Pro access">
        <p>
          <b>Pro active: {promo.daysLeft} {promo.daysLeft === 1 ? "day" : "days"} left.</b> Every friend who signs up with a
          new email through your link adds {promo.referralDays} more days.
        </p>
        <div className="tb-strip-links">
          <Link href={REFER_HREF} className="tb-strip-main">Refer a friend</Link>
        </div>
      </aside>
    )
  }

  return (
    <aside className="tb-strip" aria-label="Get Pro free">
      <p>
        <b>Refer a friend to get Pro access.</b> You get {promo.referralDays} days of Pro, with no question limit, for every
        friend who signs up with a new email through your link.
      </p>
      <div className="tb-strip-links">
        <Link href={REFER_HREF} className="tb-strip-main">Refer a friend</Link>
        <Link href="/referrals">How it works</Link>
      </div>
    </aside>
  )
}
