// The office whiteboard under the desk: the ranking written up in marker, a note about pizza
// for the quarter's best performer, and a sticky note about getting a bot of your own. The
// board, its tray and the drawings are scenery; the ranking on it is the backend's.
import type { CSSProperties, ReactNode } from 'react'

export function Whiteboard({ children }: { children: ReactNode }) {
  return (
    <div className="whiteboard">
      <div className="whiteboard-face">{children}</div>
      <div aria-hidden className="whiteboard-tray">
        {['#1f3a8a', '#c2261d', '#0a7a3d', '#0b1626'].map((c) => (
          <span key={c} className="whiteboard-marker" style={{ '--ink': c } as CSSProperties} />
        ))}
        <span className="whiteboard-eraser" />
      </div>
    </div>
  )
}

/** "Free pizza for the best Q3 performer", written in marker with a pizza drawn next to it. */
export function PizzaNote() {
  return (
    <div className="flex items-center gap-4">
      <svg aria-hidden viewBox="0 -14 150 154" className="w-32 shrink-0 overflow-visible sm:w-40" fill="none" strokeLinecap="round" strokeLinejoin="round">
        {/* steam */}
        <g stroke="#5b6577" strokeWidth="2.5">
          <path d="M52 22 q-8 -8 0 -14 q7 -6 1 -12" />
          <path d="M78 18 q-8 -8 0 -14 q7 -6 1 -12" />
          <path d="M104 22 q-8 -8 0 -14 q7 -6 1 -12" />
        </g>
        {/* the pie, drawn twice over as a marker does */}
        <g stroke="#c2261d" strokeWidth="4">
          <path d="M77 30 c34 -1 56 22 55 52 c-1 30 -24 52 -55 52 c-31 0 -55 -22 -55 -52 c0 -30 22 -51 55 -52 z" />
          <path d="M79 40 c26 0 43 18 43 42 c0 24 -18 42 -44 42 c-26 0 -45 -18 -45 -42 c0 -24 20 -42 46 -42 z" strokeWidth="2.5" />
        </g>
        {/* the cuts */}
        <g stroke="#c2261d" strokeWidth="2.5">
          <path d="M78 34 l-1 96 M30 82 l96 1 M43 48 l68 68 M112 48 l-68 68" />
        </g>
        {/* the topping */}
        <g fill="#c2261d" stroke="#c2261d" strokeWidth="2">
          <circle cx="60" cy="60" r="6" />
          <circle cx="97" cy="64" r="6" />
          <circle cx="62" cy="103" r="6" />
          <circle cx="98" cy="101" r="6" />
          <circle cx="92" cy="45" r="4" />
          <circle cx="48" cy="82" r="4" />
        </g>
        <g stroke="#0a7a3d" strokeWidth="3">
          <path d="M72 76 q6 -8 12 0 M70 94 q8 6 14 -2 M104 82 q6 -6 10 2" />
        </g>
      </svg>
      <p className="hand min-w-0 text-[2.6rem] font-bold leading-[0.95] text-[#c2261d] sm:text-[3.4rem]">
        <span className="marker-under">Free pizza</span>
        <span className="block text-[1.9rem] leading-none text-[#1f3a8a] sm:text-[2.3rem]">for the best Q3 performer!</span>
      </p>
    </div>
  )
}

/** A yellow sticky note, taped on a little askew. */
export function Sticky({ children }: { children: ReactNode }) {
  return <div className="sticky-note">{children}</div>
}
