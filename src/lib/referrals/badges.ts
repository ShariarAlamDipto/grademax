// Referral badges are named after astronomy. They count qualified signups
// (rewarded, or valid but over a cap), and ambassadors earn the same ladder.

export interface AstronomyTier {
  name: string
  /** Qualified signups needed. */
  threshold: number
  /** What the badge shows, for the icon. */
  glyph: "comet" | "moon" | "planet" | "star" | "nebula" | "galaxy"
}

export const ASTRONOMY_TIERS: readonly AstronomyTier[] = [
  { name: "Comet", threshold: 1, glyph: "comet" },
  { name: "Moon", threshold: 5, glyph: "moon" },
  { name: "Planet", threshold: 15, glyph: "planet" },
  { name: "Star", threshold: 40, glyph: "star" },
  { name: "Nebula", threshold: 80, glyph: "nebula" },
  { name: "Galaxy", threshold: 150, glyph: "galaxy" },
]

export interface ReferralBadge {
  count: number
  tier: AstronomyTier | null
  next: AstronomyTier | null
  /** 0-1 towards the next tier (1 at the top). */
  progress: number
}

export function evaluateReferralBadge(rawCount: number): ReferralBadge {
  const count = Math.max(0, Math.floor(Number.isFinite(rawCount) ? rawCount : 0))
  const reached = ASTRONOMY_TIERS.filter(t => count >= t.threshold)
  const tier = reached.length > 0 ? reached[reached.length - 1] : null
  const next = ASTRONOMY_TIERS[reached.length] ?? null
  const base = tier?.threshold ?? 0
  const progress = next ? Math.min(1, Math.max(0, (count - base) / (next.threshold - base))) : 1
  return { count, tier, next, progress }
}
