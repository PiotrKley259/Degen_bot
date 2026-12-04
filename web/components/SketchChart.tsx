// The drawings on a trade memo: the price with its levels, and reward against risk, drawn as
// if by hand with a pen and a ruler that slips a little. Every line comes from the call's own
// numbers; only the wobble is made up, and it is the same every time for the same call.
import type { Candle } from '@/lib/api-types'
import { price } from '@/lib/format'

const PEN = '#1f3a8a'
const PENCIL = '#5b6577'
const GREEN = '#0a7a3d'
const RED = '#c2261d'

/** A repeatable stream of numbers in [0, 1) for a seed, so a call's drawing never changes. */
function stream(seed: string): () => number {
  let h = 2166136261
  for (const ch of seed) {
    h ^= ch.charCodeAt(0)
    h = Math.imul(h, 16777619)
  }
  return () => {
    h += 0x6d2b79f5
    let t = h
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const n = (v: number) => v.toFixed(1)

/** A straight line as a hand rules it: a little bowed, a little off at both ends. */
function ruled(r: () => number, x1: number, y1: number, x2: number, y2: number, slip = 1.5): string {
  const j = (k = 1) => (r() - 0.5) * 2 * slip * k
  return `M${n(x1 + j(0.6))} ${n(y1 + j(0.6))} Q${n((x1 + x2) / 2 + j())} ${n((y1 + y2) / 2 + j())} ${n(x2 + j(0.6))} ${n(y2 + j(0.6))}`
}

/** Pencil shading: slanted strokes over a box. */
function hatch(r: () => number, x1: number, y1: number, x2: number, y2: number, gap = 9): string[] {
  const out: string[] = []
  const h = y2 - y1
  for (let x = x1 - h; x < x2; x += gap) {
    // a stroke from the bottom edge up to the right, cut to the box
    const a = Math.max(x, x1)
    const b = Math.min(x + h, x2)
    if (b - a < 3) continue
    out.push(ruled(r, a, y2 - (a - x), b, y2 - (b - x), 0.8))
  }
  return out
}

const when = (t: number) => new Date(t * 1000).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })

/** The price in pen, with the entry, target and stop ruled across and the two zones shaded. */
export function SketchChart({ candles, entry, target, stop, seed, label }: { candles: Candle[]; entry: number; target: number; stop: number; seed: string; label: string }) {
  if (candles.length < 2) return <p className="hand text-xl text-muted">No chart came with this call.</p>
  const r = stream(seed)
  const W = 430
  const H = 236
  const L = 14
  const R = W - 150
  const T = 16
  const B = H - 30
  const closes = candles.map((c) => c.c)
  const min = Math.min(...closes, entry, target, stop)
  const max = Math.max(...closes, entry, target, stop)
  const pad = (max - min || 1) * 0.08
  const y = (v: number) => B - ((v - (min - pad)) / (max - min + 2 * pad)) * (B - T)
  const x = (i: number) => L + 6 + (i / (candles.length - 1)) * (R - L - 12)
  const stroke = (slip: number) => closes.map((c, i) => `${i ? 'L' : 'M'}${n(x(i) + (r() - 0.5) * slip)} ${n(y(c) + (r() - 0.5) * slip)}`).join(' ')
  const last = { x: x(closes.length - 1), y: y(closes.at(-1)!) }

  // labels of the three levels, pushed apart where the levels are close
  const levels = [
    { name: 'target', value: target, color: GREEN },
    { name: 'entry', value: entry, color: PEN },
    { name: 'stop', value: stop, color: RED },
  ]
    .map((l) => ({ ...l, y: y(l.value), at: y(l.value) }))
    .sort((a, b) => a.y - b.y)
  for (let i = 1; i < levels.length; i++) levels[i]!.at = Math.max(levels[i]!.at, levels[i - 1]!.at + 19)
  for (let i = levels.length - 2; i >= 0; i--) levels[i]!.at = Math.min(levels[i]!.at, levels[i + 1]!.at - 19)

  const zone = (a: number, b: number) => [Math.min(y(a), y(b)), Math.max(y(a), y(b))] as const
  const [gt, gb] = zone(entry, target)
  const [rt, rb] = zone(entry, stop)
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label={label}>
      {/* the two zones, shaded in pencil */}
      <g fill="none" strokeLinecap="round" strokeWidth="1.1" opacity="0.38">
        <g stroke={GREEN}>{hatch(r, L + 2, gt, R, gb).map((d, i) => <path key={i} d={d} />)}</g>
        <g stroke={RED}>{hatch(r, L + 2, rt, R, rb).map((d, i) => <path key={i} d={d} />)}</g>
      </g>
      {/* the axes, ruled */}
      <g fill="none" stroke={PENCIL} strokeLinecap="round" strokeWidth="1.5">
        <path d={ruled(r, L, T - 8, L, B + 5)} />
        <path d={ruled(r, L - 5, B, R + 8, B)} />
        {[0.25, 0.5, 0.75, 1].map((k) => (
          <path key={k} d={ruled(r, L + (R - L) * k, B - 3, L + (R - L) * k, B + 4, 0.6)} />
        ))}
      </g>
      {/* the levels */}
      {levels.map((l) => (
        <g key={l.name}>
          <path d={ruled(r, L + 2, l.y, R + 4, l.y, 1.1)} fill="none" stroke={l.color} strokeDasharray="7 5" strokeLinecap="round" strokeWidth="1.6" />
          {Math.abs(l.at - l.y) > 2 && <path d={ruled(r, R + 4, l.y, R + 10, l.at - 5, 0.4)} fill="none" stroke={l.color} strokeWidth="1" />}
          <text x={R + 12} y={l.at + 1} className="hand" fontSize="18" fontWeight="700" fill={l.color}>
            {l.name} {price(l.value)}
          </text>
        </g>
      ))}
      {/* the price: two passes of the pen */}
      <g fill="none" stroke={PEN} strokeLinecap="round" strokeLinejoin="round">
        <path d={stroke(1.6)} strokeWidth="2.4" />
        <path d={stroke(2.4)} strokeWidth="1" opacity="0.55" />
      </g>
      {/* the last close, circled */}
      <g fill="none" stroke={PEN} strokeWidth="1.4">
        <ellipse cx={last.x} cy={last.y} rx="9" ry="7" transform={`rotate(${n(-18 + r() * 12)} ${n(last.x)} ${n(last.y)})`} />
        <ellipse cx={last.x + 0.8} cy={last.y - 0.6} rx="10" ry="6.2" opacity="0.6" transform={`rotate(${n(8 + r() * 14)} ${n(last.x)} ${n(last.y)})`} />
      </g>
      <text x={L + 4} y={H - 8} className="hand" fontSize="16" fill={PENCIL}>
        {when(candles[0]!.t)}
      </text>
      <text x={R} y={H - 8} textAnchor="end" className="hand" fontSize="16" fill={PENCIL}>
        {when(candles.at(-1)!.t)}
      </text>
    </svg>
  )
}

/** How far the price has to go to the target and to the stop, as two shaded bars side by side. */
export function SketchOdds({ entry, target, stop, seed }: { entry: number; target: number; stop: number; seed: string }) {
  const r = stream(`${seed}:odds`)
  const reward = (Math.abs(target - entry) / entry) * 100
  const risk = (Math.abs(stop - entry) / entry) * 100
  const W = 210
  const H = 170
  const base = H - 40
  const top = 30
  const scale = (base - top) / Math.max(reward, risk, 0.0001)
  const bars = [
    { name: 'to target', value: reward, text: `+${reward.toFixed(1)}%`, color: GREEN, x: 34 },
    { name: 'to stop', value: risk, text: `-${risk.toFixed(1)}%`, color: RED, x: 122 },
  ]
  const ratio = risk > 0 ? reward / risk : null
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label={`Price move to the target ${reward.toFixed(1)} percent, to the stop ${risk.toFixed(1)} percent${ratio ? `, reward to risk ${ratio.toFixed(1)} to 1` : ''}`}>
      <path d={ruled(r, 12, base, W - 10, base)} fill="none" stroke={PENCIL} strokeLinecap="round" strokeWidth="1.5" />
      {bars.map((b) => {
        const h = Math.max(4, b.value * scale)
        const w = 54
        return (
          <g key={b.name}>
            <g fill="none" stroke={b.color} strokeLinecap="round" strokeWidth="1.1" opacity="0.45">
              {hatch(r, b.x, base - h, b.x + w, base, 7).map((d, i) => (
                <path key={i} d={d} />
              ))}
            </g>
            <g fill="none" stroke={b.color} strokeLinecap="round" strokeWidth="1.8">
              <path d={ruled(r, b.x, base, b.x, base - h, 1)} />
              <path d={ruled(r, b.x, base - h, b.x + w, base - h, 1)} />
              <path d={ruled(r, b.x + w, base - h, b.x + w, base, 1)} />
            </g>
            <text x={b.x + w / 2} y={base - h - 7} textAnchor="middle" className="hand" fontSize="21" fontWeight="700" fill={b.color}>
              {b.text}
            </text>
            <text x={b.x + w / 2} y={base + 17} textAnchor="middle" className="hand" fontSize="17" fill={PENCIL}>
              {b.name}
            </text>
          </g>
        )
      })}
      {ratio !== null && (
        <text x={W / 2} y={H - 3} textAnchor="middle" className="hand" fontSize="17" fill={PEN}>
          reward to risk: {ratio.toFixed(1)} to 1
        </text>
      )}
    </svg>
  )
}
