import { isProActive } from "./toolLimits"

export const PRO_CELEBRATED_KEY_PREFIX = "gm_pro_celebrated:"

// Celebrate when the pack is active and this browser has not yet celebrated
// this exact expiry. A new grant or an extension changes pro_until, so it
// celebrates again; a revoke or an expired pack never does.
export function shouldCelebratePro(
  proUntil: unknown,
  lastCelebrated: string | null,
  now: number = Date.now(),
): proUntil is string {
  return typeof proUntil === "string" && isProActive(proUntil, now) && lastCelebrated !== proUntil
}
