import type { Candle } from '@/lib/api-types'
import { price } from '@/lib/format'

/** Closing prices with entry, target and stop lines. The receipt for a call. */
export function MiniChart({ candles, entry, target, stop, label }: { candles: Candle[]; entry: number; target: number; stop: number; label: string }) {
  if (candles.length < 2) return null
  const W = 320
  const H = 110
  const closes = candles.map((c) => c.c)
  const lo = Math.min(...closes, entry, target, stop)
  const hi = Math.max(...closes, entry, target, stop)
  const y = (v: number) => H - 6 - ((v - lo) / (hi - lo || 1)) * (H - 12)
  const x = (i: number) => (i / (candles.length - 1)) * W
  const path = closes.map((c, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)} ${y(c).toFixed(1)}`).join(' ')
  const line = (v: number, color: string, name: string) => (
    <g>
      <line x1="0" x2={W} y1={y(v)} y2={y(v)} stroke={color} strokeDasharray="4 4" strokeWidth="1" />
      <text x={W - 2} y={y(v) - 3} textAnchor="end" fontSize="9" fill={color}>
        {name} {price(v)}
      </text>
    </g>
  )
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="h-28 w-full" role="img" aria-label={label}>
      {line(target, '#0a7a3d', 'target')}
      {line(entry, '#4a5567', 'entry')}
      {line(stop, '#c2261d', 'stop')}
      <path d={path} fill="none" stroke="#0b1626" strokeWidth="1.75" />
    </svg>
  )
}
