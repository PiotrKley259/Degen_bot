// One small original SVG per persona. Dead degens are drawn in grey.
const COLORS: Record<string, string> = { train: '#a3e635', knife: '#38bdf8', ath: '#f472b6', moon: '#facc15', martingale: '#fb923c' }

export function Avatar({ persona, dead = false, size = 56, title }: { persona: string; dead?: boolean; size?: number; title?: string }) {
  const c = dead ? '#6b7280' : (COLORS[persona] ?? '#9aa3ad')
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" role="img" aria-label={title ?? `${persona} avatar`} className="shrink-0">
      <rect width="64" height="64" rx="16" fill="#1b1f26" stroke={c} strokeOpacity="0.5" />
      <g fill="none" stroke={c} strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">{SHAPES[persona] ?? SHAPES.unknown}</g>
      {dead && <path d="M12 12 L52 52 M52 12 L12 52" stroke="#6b7280" strokeWidth="2" opacity="0.35" />}
    </svg>
  )
}

const SHAPES: Record<string, React.ReactNode> = {
  // a locomotive charging up and to the right
  train: (
    <>
      <path d="M10 44 h34 v-14 h-22 v14" />
      <path d="M44 44 h8 v-8 l-8 -6" />
      <path d="M28 30 v-8 h6 v8" />
      <circle cx="18" cy="48" r="4" />
      <circle cx="38" cy="48" r="4" />
      <path d="M36 16 q4 -6 10 -4 q4 -6 10 0" />
    </>
  ),
  // a falling knife with a hopeful hand below
  knife: (
    <>
      <path d="M32 8 l6 18 h-12 z" />
      <path d="M32 26 v8" />
      <path d="M18 48 q4 -8 10 -6 q4 -6 8 0 q6 -2 10 6" />
      <path d="M14 20 v6 M50 16 v6" opacity="0.6" />
    </>
  ),
  // a mountain top with a tiny short flag
  ath: (
    <>
      <path d="M8 50 l16 -22 l8 8 l10 -22 l14 36 z" />
      <path d="M42 14 v-6 h8 l-3 3 l3 3 h-8" />
      <path d="M50 30 l4 6 l4 -6" />
    </>
  ),
  // a smiling crescent moon and two stars
  moon: (
    <>
      <path d="M38 12 a20 20 0 1 0 14 34 a16 16 0 1 1 -14 -34 z" />
      <path d="M26 38 q4 4 8 0" />
      <path d="M48 14 v6 M45 17 h6 M52 30 v4 M50 32 h4" />
    </>
  ),
  // two dice, double or nothing
  martingale: (
    <>
      <rect x="8" y="22" width="22" height="22" rx="4" />
      <rect x="34" y="14" width="22" height="22" rx="4" transform="rotate(12 45 25)" />
      <circle cx="19" cy="33" r="1.5" fill="currentColor" />
      <circle cx="14" cy="28" r="1.5" />
      <circle cx="24" cy="38" r="1.5" />
      <circle cx="41" cy="20" r="1.5" />
      <circle cx="49" cy="30" r="1.5" />
    </>
  ),
  unknown: <circle cx="32" cy="32" r="14" />,
}
