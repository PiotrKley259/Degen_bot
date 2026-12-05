'use client'

import { useState } from 'react'
import { signedUsd } from '@/lib/format'

type Point = { at: string; pnl_usd: number }

const W = 720
const H = 240
const PAD = { left: 58, right: 16, top: 14, bottom: 26 }
const day = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric' })
const moment = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })

/**
 * Realized profit and loss summed over time: one step per closed trade, starting from zero at
 * `from`. One series, so no legend; the zero line is the reference. Hovering or focusing the
 * plot reads out the nearest point; the trades table below is the same data in rows.
 */
export function PnlCurve({ points, from }: { points: Point[]; from: string }) {
  const [at, setAt] = useState<number | null>(null)
  const all = [{ at: from, pnl_usd: 0 }, ...points]
  const times = all.map((p) => Date.parse(p.at))
  const t0 = times[0]!
  const t1 = Math.max(times[times.length - 1]!, t0 + 1)
  const values = all.map((p) => p.pnl_usd)
  const lo = Math.min(0, ...values)
  const hi = Math.max(0, ...values)
  const span = hi - lo || 1
  const x = (t: number) => PAD.left + ((t - t0) / (t1 - t0)) * (W - PAD.left - PAD.right)
  const y = (v: number) => PAD.top + ((hi - v) / span) * (H - PAD.top - PAD.bottom)
  // a result changes when a trade closes and holds until the next one: a stepped line
  const path = all.map((p, i) => (i === 0 ? `M${x(times[i]!).toFixed(1)} ${y(p.pnl_usd).toFixed(1)}` : `H${x(times[i]!).toFixed(1)} V${y(p.pnl_usd).toFixed(1)}`)).join(' ')
  const ticks = lo === 0 || hi === 0 ? [lo, hi] : [lo, 0, hi]
  const last = all[all.length - 1]!
  const shown = at === null ? null : all[at]!
  const nearest = (clientX: number, box: DOMRect) => {
    const px = ((clientX - box.left) / box.width) * W
    let best = 0
    times.forEach((t, i) => {
      if (Math.abs(x(t) - px) < Math.abs(x(times[best]!) - px)) best = i
    })
    setAt(best)
  }
  return (
    <figure className="space-y-1">
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="w-full touch-none select-none"
        role="img"
        tabIndex={0}
        aria-label={`Realized result over time, ${points.length} closed trade${points.length === 1 ? '' : 's'}; now ${signedUsd(last.pnl_usd)}. Arrow keys step through the trades.`}
        onPointerMove={(e) => nearest(e.clientX, e.currentTarget.getBoundingClientRect())}
        onPointerDown={(e) => nearest(e.clientX, e.currentTarget.getBoundingClientRect())}
        onPointerLeave={() => setAt(null)}
        onBlur={() => setAt(null)}
        onKeyDown={(e) => {
          if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return
          e.preventDefault()
          const step = e.key === 'ArrowRight' ? 1 : -1
          setAt((i) => Math.min(all.length - 1, Math.max(0, (i ?? (step > 0 ? -1 : all.length)) + step)))
        }}
      >
        {ticks.map((v) => (
          <g key={v}>
            <line x1={PAD.left} x2={W - PAD.right} y1={y(v)} y2={y(v)} stroke={v === 0 ? '#4a5567' : '#c5cad3'} strokeWidth="1" strokeDasharray={v === 0 ? undefined : '3 4'} />
            <text x={PAD.left - 8} y={y(v) + 4} textAnchor="end" fontSize="12" fill="#4a5567" className="font-mono">
              {signedUsd(v)}
            </text>
          </g>
        ))}
        <text x={PAD.left} y={H - 6} fontSize="12" fill="#4a5567">
          {day.format(t0)}
        </text>
        <text x={W - PAD.right} y={H - 6} textAnchor="end" fontSize="12" fill="#4a5567">
          {day.format(t1)}
        </text>
        <path d={path} fill="none" stroke="#0b4ea2" strokeWidth="2" strokeLinejoin="round" />
        <circle cx={x(times[times.length - 1]!)} cy={y(last.pnl_usd)} r="4.5" fill="#0b4ea2" stroke="#ffffff" strokeWidth="2" />
        {shown && at !== null && (
          <g>
            <line x1={x(times[at]!)} x2={x(times[at]!)} y1={PAD.top} y2={H - PAD.bottom} stroke="#0b1626" strokeWidth="1" />
            <circle cx={x(times[at]!)} cy={y(shown.pnl_usd)} r="5" fill="#0b4ea2" stroke="#ffffff" strokeWidth="2" />
          </g>
        )}
      </svg>
      <figcaption role="status" className="min-h-6 text-sm text-muted">
        {shown ? (
          <>
            <span className="font-mono text-text">{signedUsd(shown.pnl_usd)}</span> {at === 0 ? 'before the first trade closed' : `after trade ${at} closed`}, {moment.format(Date.parse(shown.at))}
          </>
        ) : (
          'Each step is a closed trade. Point at the line for the result at that moment.'
        )}
      </figcaption>
    </figure>
  )
}
