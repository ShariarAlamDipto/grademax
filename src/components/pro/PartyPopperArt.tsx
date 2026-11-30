// Vector party popper for the Pro celebration, drawn in the site's gold.
// Decorative only, so it is hidden from screen readers.
export default function PartyPopperArt({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 72 72" aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id="gm-proc-cone" x1="0" y1="1" x2="1" y2="0">
          <stop offset="0" stopColor="#B88A36" />
          <stop offset="0.55" stopColor="#E4C57E" />
          <stop offset="1" stopColor="#C9A04A" />
        </linearGradient>
      </defs>

      {/* Streamers */}
      <path d="M34 34c3-8-4-11 0-19s9-6 8-12" fill="none" stroke="#6EA8FE" strokeWidth="3" strokeLinecap="round" />
      <path d="M38 38c8-2 9-10 17-10s9 6 13 4" fill="none" stroke="#E8826B" strokeWidth="3" strokeLinecap="round" />
      <path d="M37 35c5-7 12-6 14-14" fill="none" stroke="#E4C57E" strokeWidth="3" strokeLinecap="round" />

      {/* Cone */}
      <path d="M7 66 23 30l19 19Z" fill="url(#gm-proc-cone)" />
      <path d="M13.6 51.4 16.3 45.3 27.7 56.7 21.6 59.4Z" fill="#1A1206" opacity="0.22" />
      <path d="M18.9 39.5 21 34.8 37.2 51 32.5 53.1Z" fill="#1A1206" opacity="0.22" />
      <ellipse cx="32.5" cy="39.5" rx="13.4" ry="3.6" transform="rotate(45 32.5 39.5)" fill="#8A5A00" />
      <ellipse cx="32.5" cy="39.5" rx="10.6" ry="2" transform="rotate(45 32.5 39.5)" fill="#1A1206" opacity="0.35" />

      {/* Confetti bits */}
      <rect x="50" y="10" width="6" height="3" rx="1" transform="rotate(30 53 11.5)" fill="#6EA8FE" />
      <rect x="22" y="12" width="6" height="3" rx="1" transform="rotate(-25 25 13.5)" fill="#E8826B" />
      <rect x="58" y="44" width="6" height="3" rx="1" transform="rotate(60 61 45.5)" fill="#C9A04A" />
      <circle cx="62" cy="20" r="2.2" fill="#E4C57E" />
      <circle cx="16" cy="24" r="1.8" fill="#6EA8FE" />
      <circle cx="48" cy="52" r="1.8" fill="#E8826B" />

      {/* Sparkle */}
      <path d="M58 2.5c.6 3.2 1.8 4.4 5 5-3.2.6-4.4 1.8-5 5-.6-3.2-1.8-4.4-5-5 3.2-.6 4.4-1.8 5-5Z" fill="#E4C57E" />
    </svg>
  )
}
