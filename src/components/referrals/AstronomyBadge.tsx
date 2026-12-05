import type { AstronomyTier } from "@/lib/referrals/badges"

interface AstronomyBadgeProps {
  glyph: AstronomyTier["glyph"]
  size?: number
  /** Greyed out: a tier not reached yet. */
  locked?: boolean
  /** Spoken name, e.g. the tier name; falls back to the glyph. */
  label?: string
}

const NIGHT = "#0b1020"

// Six small night-sky glyphs, drawn on a dark disc so they read in both themes.
export default function AstronomyBadge({ glyph, size = 64, locked = false, label }: AstronomyBadgeProps) {
  const opacity = locked ? 0.28 : 1
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" role="img" aria-label={`${label ?? glyph} badge${locked ? " (not earned yet)" : ""}`} style={{ opacity }}>
      <circle cx="32" cy="32" r="30" fill={NIGHT} stroke="#f59e0b" strokeWidth="2" />
      {glyph === "comet" && (
        <g>
          <path d="M14 48 L36 28" stroke="#93c5fd" strokeWidth="6" strokeLinecap="round" opacity="0.35" />
          <path d="M18 44 L38 30" stroke="#bfdbfe" strokeWidth="3" strokeLinecap="round" opacity="0.6" />
          <circle cx="40" cy="26" r="7" fill="#fde68a" />
        </g>
      )}
      {glyph === "moon" && (
        <g>
          <circle cx="32" cy="32" r="14" fill="#fde68a" />
          <circle cx="38" cy="28" r="12" fill={NIGHT} />
          <circle cx="46" cy="16" r="1.4" fill="#fff" /><circle cx="18" cy="18" r="1.1" fill="#fff" />
        </g>
      )}
      {glyph === "planet" && (
        <g>
          <circle cx="32" cy="32" r="12" fill="#f59e0b" />
          <ellipse cx="32" cy="34" rx="22" ry="6" fill="none" stroke="#fde68a" strokeWidth="2.5" transform="rotate(-18 32 34)" />
          <path d="M22 30 Q32 26 42 30" stroke="#b45309" strokeWidth="1.5" fill="none" />
        </g>
      )}
      {glyph === "star" && (
        <path
          d="M32 12 L37.5 25 L51 26 L40.7 35 L44 48.5 L32 41.3 L20 48.5 L23.3 35 L13 26 L26.5 25 Z"
          fill="#fde047" stroke="#f59e0b" strokeWidth="1.5" strokeLinejoin="round"
        />
      )}
      {glyph === "nebula" && (
        <g>
          <circle cx="26" cy="30" r="13" fill="#a855f7" opacity="0.55" />
          <circle cx="38" cy="34" r="13" fill="#38bdf8" opacity="0.5" />
          <circle cx="32" cy="24" r="9" fill="#f472b6" opacity="0.5" />
          <circle cx="20" cy="46" r="1.2" fill="#fff" /><circle cx="46" cy="20" r="1.2" fill="#fff" /><circle cx="34" cy="38" r="1.2" fill="#fff" />
        </g>
      )}
      {glyph === "galaxy" && (
        <g fill="none" strokeLinecap="round">
          <path d="M32 32 C32 24 42 22 46 28 C50 36 40 44 30 42 C20 40 16 28 24 20" stroke="#c4b5fd" strokeWidth="3" />
          <path d="M32 32 C32 40 22 42 18 36 C14 28 24 20 34 22 C44 24 48 36 40 44" stroke="#7dd3fc" strokeWidth="2" opacity="0.7" />
          <circle cx="32" cy="32" r="4" fill="#fde68a" stroke="none" />
        </g>
      )}
    </svg>
  )
}
