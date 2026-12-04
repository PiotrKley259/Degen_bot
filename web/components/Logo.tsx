// The mark: a stock arrow that zigzags up and to the right over a chart grid, as on a trading
// screen where everything only goes up. The same drawing is the site's icon (app/icon.svg).

/** The points of the arrow, shared with the big screen in the hall (0..40 on both axes). */
export const ARROW = {
  line: [
    [4.5, 31.5],
    [13, 20.5],
    [19.5, 27],
    [30, 12.9],
  ],
  head: [
    [36, 5],
    [35.2, 17.2],
    [24.8, 9],
  ],
} as const

const points = (list: readonly (readonly [number, number])[]) => list.map((p) => p.join(',')).join(' ')

export function Logo({ className = 'size-9' }: { className?: string }) {
  return (
    <svg aria-hidden viewBox="0 0 40 40" className={`shrink-0 ${className}`}>
      <rect x="1" y="1" width="38" height="38" rx="8" fill="#0b1626" />
      {/* the chart behind: grid lines and a few bars */}
      <g stroke="#2a4a7c" strokeWidth="1">
        <path d="M2 13.5h36M2 26.5h36M13.5 2v36M26.5 2v36" />
      </g>
      <g fill="#1f5fb8">
        <rect x="6" y="31" width="4" height="5" />
        <rect x="14" y="28" width="4" height="8" />
        <rect x="22" y="30" width="4" height="6" />
        <rect x="30" y="24" width="4" height="12" />
      </g>
      {/* the arrow, with a dark copy a little off under it */}
      <g transform="translate(1.2 1.4)" opacity="0.55">
        <polyline points={points(ARROW.line)} fill="none" stroke="#000000" strokeWidth="5.4" strokeLinejoin="miter" />
        <polygon points={points(ARROW.head)} fill="#000000" />
      </g>
      <polyline points={points(ARROW.line)} fill="none" stroke="#ff8a1f" strokeWidth="5.4" strokeLinejoin="miter" />
      <polygon points={points(ARROW.head)} fill="#ff8a1f" />
      <polyline points={points(ARROW.line)} fill="none" stroke="#ffc46b" strokeWidth="1.4" strokeLinejoin="miter" transform="translate(-0.9 -1.1)" />
    </svg>
  )
}
