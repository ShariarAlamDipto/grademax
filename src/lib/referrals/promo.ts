import { proDaysLeft, type QuestionLimit } from "@/lib/toolLimits"
import { WELCOME_PRO_DAYS } from "@/lib/welcomePro"
import { REFERRAL_DAYS } from "./constants"

// Which free-Pro promotion the Worksheet Generator / Test Builder strip shows.
// Pure, so the rule is tested without React (tests/pro-promo.test.ts).

export interface ProPromoInput {
  authLoading: boolean
  limitLoaded: boolean
  signedIn: boolean
  isTeacher: boolean
  isAdmin: boolean
  limit: QuestionLimit
  proUntil: string | null
  now?: number
}

export type ProPromo =
  | { kind: "visitor"; welcomeDays: number; referralDays: number }
  | { kind: "limited"; referralDays: number }
  | { kind: "pro"; daysLeft: number; referralDays: number }

export function proPromo(input: ProPromoInput): ProPromo | null {
  if (input.authLoading) return null
  const referralDays = REFERRAL_DAYS.member
  if (!input.signedIn) return { kind: "visitor", welcomeDays: WELCOME_PRO_DAYS, referralDays }
  // Referral rewards are for students only.
  if (input.isTeacher || input.isAdmin || !input.limitLoaded) return null
  if (input.limit !== null) return { kind: "limited", referralDays }
  const daysLeft = proDaysLeft(input.proUntil, input.now ?? Date.now())
  return daysLeft > 0 ? { kind: "pro", daysLeft, referralDays } : null
}
