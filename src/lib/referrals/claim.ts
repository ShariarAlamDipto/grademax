import type { AttributeOutcome } from "./service"

// What a student sees after typing a friend's code on /referrals. Never says
// whose code it is or why a referral was refused beyond what the student can fix.

export interface ClaimReply {
  ok: boolean
  /** HTTP status for the API route. */
  status: number
  message: string
}

const REFUSED: Record<string, string> = {
  self_referral: "You can't use your own code.",
  referrer_not_older: "That code can't be used: it belongs to an account that joined after yours.",
  not_new_signup: "A friend's code can only be added in your first 7 days on GradeMax.",
  invalid_code: "We couldn't find that code. Please check it with your friend.",
}

export function claimReply(outcome: AttributeOutcome, friendBonusDays: number): ClaimReply {
  switch (outcome.outcome) {
    case "recorded": {
      if (outcome.status === "rewarded" || outcome.status === "capped") {
        const days = outcome.friendDays
        return {
          ok: true,
          status: 200,
          message: days > 0
            ? `Done! Your friend's code is added and you got ${days} extra day${days === 1 ? "" : "s"} of Pro.`
            : "Done! Your friend's code is added.",
        }
      }
      if (outcome.status === "held") {
        return {
          ok: true,
          status: 200,
          message: `Your friend's code is added. We check some invites by hand; your ${friendBonusDays} bonus days arrive once it is approved.`,
        }
      }
      return { ok: false, status: 422, message: REFUSED[outcome.reason ?? ""] ?? "That code can't be used for your account." }
    }
    case "not_new":
      return { ok: false, status: 422, message: REFUSED.not_new_signup }
    case "unconfirmed":
      return { ok: false, status: 422, message: "Please confirm your email address first, then add the code." }
    case "no_code":
      return { ok: false, status: 400, message: "That doesn't look like a referral code. Codes have 8 letters and numbers." }
    case "unknown_code":
      return { ok: false, status: 404, message: REFUSED.invalid_code }
    case "disabled":
      return { ok: true, status: 202, message: "Thanks! We saved your friend's code. It will be counted the next time you sign in." }
    default:
      return { ok: false, status: 503, message: "We couldn't add the code just now. Please try again in a moment." }
  }
}
