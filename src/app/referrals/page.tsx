import type { Metadata } from "next"
import ReferralsClient from "./ReferralsClient"

export const metadata: Metadata = {
  title: "Refer & Earn",
  description: "Share your GradeMax link and earn free Pro days for every friend who joins.",
  robots: { index: false, follow: false },
}

export default function ReferralsPage() {
  return <ReferralsClient />
}
