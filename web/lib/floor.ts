// Layout and data for the 3D trading floor. Pure functions, so they are tested
// without WebGL. World units are metres: floor at y = 0, camera looking at -z.
import type { Call, RankRow } from './api-types'
import type { Degen } from './degens'
import { pct, price } from './format'

export type Vec2 = { x: number; z: number }

/** Trading posts, one per venue: brokers gather around the post of their venue. */
export const POSTS: Record<string, Vec2 & { title: string }> = {
  derive: { x: -4.6, z: -0.5, title: 'DERIVE TESTNET' },
  binance: { x: 4.6, z: -0.5, title: 'BINANCE TESTNET' },
}

const DEG = Math.PI / 180
// Rings around a post, front (towards the camera, +z) first. Angles from +z towards +x.
const RINGS: { r: number; angles: number[] }[] = [
  { r: 2.3, angles: [-40, 40, -85, 85, -130, 130] },
  { r: 3.6, angles: [-20, 20, -60, 60, -100, 100, -140, 140, 0] },
  { r: 4.9, angles: [-10, 10, -35, 35, -60, 60, -85, 85] },
]

/** Half-width of the aisle down the middle of the floor: the two crowds never meet there. */
const AISLE = 0.8

/**
 * The n-th standing spot around a post: the rings above, then wider rings, skipping
 * spots that would cross the central aisle into the other post's crowd.
 */
export function postSlot(post: Vec2, n: number): Vec2 {
  let found = -1
  for (const spot of candidates(post)) {
    if (Math.sign(post.x || 1) * spot.x < AISLE) continue
    if (++found === n) return spot
  }
  throw new Error('unreachable')
}

function* candidates(post: Vec2): Generator<Vec2> {
  for (const ring of RINGS) for (const a of ring.angles) yield around(post, ring.r, a)
  const perRing = 12
  for (let k = 0; ; k++) for (let j = 0; j < perRing; j++) yield around(post, 6.2 + k * 1.3, -110 + j * (220 / (perRing - 1)))
}

const around = (p: Vec2, r: number, deg: number): Vec2 => ({ x: round(p.x + r * Math.sin(deg * DEG)), z: round(p.z + r * Math.cos(deg * DEG)) })
const round = (v: number) => Math.round(v * 1000) / 1000

export type BrokerSlot = Vec2 & { degen: Degen; post: string }

/**
 * Where each live degen stands: around the post of its venue, in key order, so a
 * broker keeps its spot as others join. Unknown venues go to the emptier post.
 */
export function brokerSlots(degens: Degen[]): BrokerSlot[] {
  const byPost: Record<string, Degen[]> = Object.fromEntries(Object.keys(POSTS).map((k) => [k, []]))
  const sorted = [...degens].sort((a, b) => indexOf(a) - indexOf(b) || a.label.localeCompare(b.label))
  for (const d of sorted) {
    const key = d.venue in POSTS ? d.venue : Object.keys(byPost).sort((a, b) => byPost[a]!.length - byPost[b]!.length)[0]!
    byPost[key]!.push(d)
  }
  return Object.entries(byPost).flatMap(([key, list]) => list.map((degen, n) => ({ ...postSlot(POSTS[key]!, n), degen, post: key })))
}

const indexOf = (d: Degen) => Number(d.ens.records['degen-index'] ?? Number.MAX_SAFE_INTEGER)

/** Small seeded generator (mulberry32), so the scenery never moves between renders. */
export function seeded(seed: number) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/**
 * Spots for the anonymous background crowd: behind and beside the posts, never
 * on a broker or inside a post. Decoration only: no data.
 */
export function crowdSlots(count: number, avoid: Vec2[], seed = 7): (Vec2 & { phase: number; scale: number })[] {
  const rand = seeded(seed)
  const out: (Vec2 & { phase: number; scale: number })[] = []
  const blocked = [...avoid.map((p) => ({ ...p, r: 1.1 })), ...Object.values(POSTS).map((p) => ({ x: p.x, z: p.z, r: 1.9 }))]
  // keep a lane open in front of each broker, so the crowd never hides one from the gallery
  const inFront = (p: Vec2) => avoid.some((b) => Math.abs(p.x - b.x) < 0.95 && p.z > b.z && p.z < b.z + 4.5)
  for (let tries = 0; out.length < count && tries < count * 60; tries++) {
    const p = { x: round(-11.5 + rand() * 23), z: round(-7.6 + rand() * 12.6) }
    if (blocked.some((b) => Math.hypot(b.x - p.x, b.z - p.z) < b.r) || inFront(p)) continue
    if (out.some((o) => Math.hypot(o.x - p.x, o.z - p.z) < 0.82)) continue
    out.push({ ...p, phase: rand() * Math.PI * 2, scale: 0.92 + rand() * 0.16 })
  }
  return out
}

/** Spots for paper order slips on the floor. */
export function slipSlots(count: number, seed = 11): (Vec2 & { rot: number })[] {
  const rand = seeded(seed)
  return Array.from({ length: count }, () => ({ x: round(-12 + rand() * 24), z: round(-8 + rand() * 14), rot: rand() * Math.PI }))
}

/** The newest open call of each bot: the proposal its bubble shows. */
export function latestOpenCallPerBot(calls: Call[]): Map<string, Call> {
  const out = new Map<string, Call>()
  for (const c of calls) {
    if (c.status !== 'open') continue
    const have = out.get(c.bot)
    if (!have || Date.parse(c.created_at) > Date.parse(have.created_at)) out.set(c.bot, c)
  }
  return out
}

/**
 * Height level for each bubble, so neighbours do not cover each other. Brokers
 * nearest the camera keep the lowest bubbles; a bubble goes one level up while
 * another bubble within `minDx` (world units across the screen, about one
 * bubble width) already holds that level.
 */
export function bubbleLevels(points: { key: string; x: number; z?: number }[], minDx = 3): Map<string, number> {
  const placed: { x: number; level: number }[] = []
  const out = new Map<string, number>()
  for (const p of [...points].sort((a, b) => (b.z ?? 0) - (a.z ?? 0) || a.x - b.x || a.key.localeCompare(b.key))) {
    let level = 0
    while (placed.some((q) => q.level === level && Math.abs(q.x - p.x) < minDx)) level++
    placed.push({ x: p.x, level })
    out.set(p.key, level)
  }
  return out
}

export type TickerItem = { symbol: string; value: string; change: number | null }

/** Ticker tape: the bots as tickers (their return) and the assets they are calling (last price, change over the chart). */
export function tickerItems(ranking: RankRow[], calls: Call[]): TickerItem[] {
  const bots = ranking.map((r) => ({ symbol: r.label.toUpperCase(), value: pct(r.return_pct), change: r.return_pct }))
  const assets = new Map<string, TickerItem>()
  for (const c of [...calls].sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at))) {
    if (assets.has(c.asset)) continue
    const candles = c.receipts.chart.candles
    const first = candles[0]
    const last = candles.at(-1)
    if (!first || !last) continue
    const change = ((last.c - first.c) / first.c) * 100
    assets.set(c.asset, { symbol: c.asset, value: price(last.c), change: Math.round(change * 100) / 100 })
  }
  return [...bots, ...assets.values()]
}

/** How each persona dresses on the floor. Every bot wears the amber ink, so bots stand out from the paper crowd. */
export type Look = { jacket: string; accessory: 'headband' | 'plaster' | 'glasses' | 'bun' | 'visor' | 'none'; hair: string }
const LOOKS: Record<string, Look> = {
  train: { jacket: '#f4a150', accessory: 'headband', hair: '#1b1612' },
  knife: { jacket: '#f4a150', accessory: 'plaster', hair: '#2a2420' },
  ath: { jacket: '#f4a150', accessory: 'glasses', hair: '#1b1612' },
  moon: { jacket: '#f4a150', accessory: 'bun', hair: '#efe6d4' },
  martingale: { jacket: '#f4a150', accessory: 'visor', hair: '#1b1612' },
}
export const personaLook = (key: string): Look => LOOKS[key] ?? { jacket: '#f4a150', accessory: 'none', hair: '#1b1612' }

// In the two-ink print every face is paper, as in the drawings the look comes from; light and shade do the rest.
const SKIN = ['#f6ece0', '#efe2cf', '#f3e7d6', '#ebdcc6', '#f8f0e4', '#eee0cb']
export const skinTone = (index: number) => SKIN[((index % SKIN.length) + SKIN.length) % SKIN.length]!

/** Where the camera stands and what it looks at. `sweep`: drift along the line of brokers. */
/** pos and look in world units; shift slides the picture down by that share of the screen height. */
export type CameraView = { pos: [number, number, number]; look: [number, number, number]; sweep: boolean; shift?: number }

/** The gallery view of the whole floor, the home page. */
export const HOME_VIEW: CameraView = { pos: [0, 5.6, 13.2], look: [0, 2.1, -2], sweep: true, shift: 0.23 }

/**
 * Each page of the site has its own spot in the hall: the floor from the
 * gallery, the line of brokers, the trading post where bots are adopted, the
 * floor from above for the graveyard, and a close-up of one broker on its page.
 */
export function cameraViewFor(path: string, slots: BrokerSlot[]): CameraView {
  if (path.startsWith('/degens')) return { pos: [0, 2.8, 9.4], look: [0, 1.8, -0.8], sweep: true }
  const post = POSTS.derive
  if (path.startsWith('/adopt') && post) return { pos: [-1.2, 2.7, 5], look: [post.x, 1.7, post.z], sweep: false }
  if (path.startsWith('/graveyard')) return { pos: [0, 15, 5.5], look: [0, 0, 0.5], sweep: false }
  const bot = path.match(/^\/bot\/([^/?#]+)/)
  if (bot) {
    const slot = slots.find((s) => s.degen.label === decodeURIComponent(bot[1]!))
    // a close-up: the broker's head peeks into the title band of its page, right of centre
    if (slot) return { pos: [slot.x + 0.6, 2.9, slot.z + 3.2], look: [slot.x - 0.25, 1.41, slot.z], sweep: false }
  }
  return HOME_VIEW
}

/** A short name for small labels on phones: the last word, ignoring a trailing "(...)". */
export function shortName(displayName: string): string {
  const words = displayName.replace(/\s*\(.*\)\s*$/, '').trim().split(/\s+/)
  return words.at(-1) || displayName
}
