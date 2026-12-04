// Layout and data for the 3D trading floor. Pure functions, so they are tested
// without WebGL. World units are metres: floor at y = 0, camera looking at -z.
import type { Call, RankRow } from './api-types'
import type { Degen } from './degens'
import { pct, price } from './format'

export type Vec2 = { x: number; z: number }

/**
 * The hall is the team's model (public/models/trading-floor.glb): 36 m wide (x), 28 m deep (z),
 * floor at y = 0, the bell podium and the big boards on the north wall (-z). The camera looks
 * in from the south.
 */
export const HALL = { halfX: 18, halfZ: 14 }

/** What DegenBot is, in three plain phrases: one line of board lettering on the hall's ticker ribbon. */
export const EXPLANATION = ['DegenBot', 'AI bots with ENS names shout trade ideas', 'Follow or fade them with testnet money']
/** The same, as the big hanging board spells it out: a title and three steps. */
export const BOARD = { title: 'A trading-floor game of AI bots', steps: ['Every broker is an ENS-named AI bot', 'Tap a bubble for its trade idea', 'Follow it or fade it, testnet only'] }

/** Centres of the model's twelve trading posts (about 2.4 m across the desks). */
export const MODEL_POSTS: Vec2[] = [
  { x: -10, z: 9.2 },
  { x: 0, z: 9.2 },
  { x: 10, z: 9.2 },
  { x: -10, z: 3.4 },
  { x: 10, z: 3.4 },
  { x: -10, z: -3.4 },
  { x: 10, z: -3.4 },
  { x: -10, z: -9.2 },
  { x: 0, z: -9.2 },
  { x: 10, z: -9.2 },
  { x: -5, z: 0 },
  { x: 5, z: 0 },
]
/** The three posts nearest the gallery are left out of the scene: that open floor is where the bots stand. */
export const STAGE_POSTS = [0, 1, 2]
const POST_R = 2.5
const solidPosts = MODEL_POSTS.filter((_, i) => !STAGE_POSTS.includes(i))

/** The two centre posts carry the venues' signs. */
export const POSTS: Record<string, Vec2 & { title: string }> = {
  derive: { ...MODEL_POSTS[10]!, title: 'DERIVE TESTNET' },
  binance: { ...MODEL_POSTS[11]!, title: 'BINANCE TESTNET' },
}

const round = (v: number) => Math.round(v * 1000) / 1000

/** Lens of the floor camera: a normal lens on wide screens, a wider one on tall, narrow screens. */
export const isTall = (aspect: number) => aspect < 1.1
export const fovFor = (aspect: number) => (isTall(aspect) ? 62 : 44)

/** The window the floor is drawn in, in CSS pixels. */
export type Screen = { width: number; height: number }
export const DESKTOP: Screen = { width: 1440, height: 900 }
const aspectOf = (s: Screen) => s.width / s.height
/** Phones and tall windows: one short label per bot (its bubble, or its name) instead of a bubble and a name tag. */
export const isCompact = (s: Screen) => isTall(aspectOf(s)) || s.width < 640

/** Sizes shared by the 3D overlays and the layout maths. Brokers are drawn bigger than life so their faces read. */
export const FIGURE = 1.3
/** Where a speech bubble's tail points, in the broker's own units. */
export const BUBBLE_Y = 2.36
/** The name tag lies at the feet, a step towards the gallery. */
export const TAG_POS = { y: -0.14, z: 0.5 }
/** Largest size in pixels of a bubble and of a name tag, shadows included. A tight tag shows the short name. */
export const LABEL = { wide: { bubble: [174, 88], tag: [158, 28], tightTag: [104, 28] }, compact: { bubble: [182, 36], tag: [182, 36], tightTag: [182, 36] } } as const
/** How far the second bubble level sits above the first, in pixels. */
export const LEVEL_PX = 98

const ROW_Z = 8.6
const ROW_STEP = -5.4
const MAX_GAP = 4.4
/** Rows of two on tall screens, going back up the hall between the posts: far enough apart that a label over one
 * row does not hide the feet of the row behind it. */
const TALL_ROWS: Vec2[] = [
  { x: 1.45, z: 7.6 },
  { x: 1.7, z: 3.2 },
  { x: 2.15, z: -3.4 },
  { x: 2.95, z: -8.3 },
]

/** Pixels per metre across the screen, at the bots' row and at the height of their bubbles. */
function rowScale(screen: Screen): number {
  const y = BUBBLE_Y * FIGURE
  const aspect = aspectOf(screen)
  return (project(HOME_VIEW, aspect, [1, y, ROW_Z]).x - project(HOME_VIEW, aspect, [0, y, ROW_Z]).x) * screen.height
}

/** Metres between two bubbles standing side by side at one height, on this screen. */
export function bubbleGap(screen: Screen): number {
  return ((isCompact(screen) ? LABEL.compact : LABEL.wide).bubble[0] + 10) / rowScale(screen)
}

/**
 * Standing spots for n bots on a screen.
 *
 * Wide screens: one row across the open floor, spread over the width in view, so that every
 * bubble has its own column; when there are more bots than columns, neighbours' bubbles take
 * turns at two heights, and past that a second row starts behind.
 * Tall screens: the camera stands inside the hall and sees a slice, so the bots stand two by
 * two going back up the hall, and each pair has its own line on screen.
 */
export function spots(n: number, screen: Screen = DESKTOP): Vec2[] {
  if (isTall(aspectOf(screen))) {
    return Array.from({ length: n }, (_, i) => {
      const row = Math.floor(i / 2)
      const lap = Math.floor(row / TALL_ROWS.length)
      const at = TALL_ROWS[row % TALL_ROWS.length]!
      // the odd one out stands in the middle of the aisle, except in the last row, where a post stands there
      const alone = i === n - 1 && n % 2 === 1 && row < TALL_ROWS.length - 1
      const side = i % 2 ? 1 : -1
      return { x: alone ? 0 : round(side * (at.x + lap * 1.6)), z: round(at.z + lap * 1.9) }
    })
  }
  const scale = rowScale(screen)
  const label = isCompact(screen) ? LABEL.compact : LABEL.wide
  // half the width of floor in view at the row, less half a bubble at each edge
  const half = Math.max(1.5, Math.min(11.4, (screen.width / 2 - label.bubble[0] / 2 - 8) / scale))
  // two bubble heights let neighbours stand at half a bubble's width; a short name tag still has to fit
  const least = Math.max(bubbleGap(screen) / 2, (label.tightTag[0] + 14) / scale)
  const perRow = Math.max(2, Math.floor((2 * half) / least) + 1)
  const rows = Math.ceil(n / perRow)
  const out: Vec2[] = []
  for (let r = 0, left = n; r < rows; r++) {
    const m = Math.ceil(left / (rows - r))
    const gap = m > 1 ? Math.min(MAX_GAP, (2 * half) / (m - 1)) : 0
    for (let i = 0; i < m; i++) out.push({ x: round((i - (m - 1) / 2) * gap), z: round(ROW_Z + r * ROW_STEP) })
    left -= m
  }
  return out
}

/** Twelve jacket colours that stay apart from each other, in the spirit of the coloured floor jackets. */
export const BOT_COLORS = ['#2fa84f', '#2f7fe6', '#e23f8f', '#f2b705', '#e5532d', '#8b4fd9', '#12a89d', '#ff8a3d', '#7a8a1f', '#b03a48', '#3f51b5', '#c97bd1']

export type BrokerSlot = Vec2 & { degen: Degen; color: string }

/**
 * Where each live degen stands and what colour it wears: left to right in key order, each in
 * a colour from its key that no other live bot has.
 */
export function brokerSlots(degens: Degen[], screen: Screen = DESKTOP): BrokerSlot[] {
  const sorted = [...degens].sort((a, b) => indexOf(a) - indexOf(b) || a.label.localeCompare(b.label))
  const place = spots(sorted.length, screen)
  const used = new Set<string>()
  return sorted.map((degen, n) => {
    const index = indexOf(degen)
    const start = Number.isSafeInteger(index) ? index : n
    let color = BOT_COLORS[start % BOT_COLORS.length]!
    for (let i = 0; i < BOT_COLORS.length && used.has(color); i++) color = BOT_COLORS[(start + i + 1) % BOT_COLORS.length]!
    used.add(color)
    return { ...place[n]!, degen, color }
  })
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
 * Spots for the anonymous crowd: on the open floor, never on a broker, inside a post or on the
 * bell podium, never in the lane between a broker and the gallery, and never so far forward
 * that the bottom of the screen would cut their legs. Decoration only: no data.
 */
export function crowdSlots(count: number, avoid: Vec2[], seed = 7, maxZ = 9): (Vec2 & { turn: number; scale: number; tone: number })[] {
  const rand = seeded(seed)
  const out: (Vec2 & { turn: number; scale: number; tone: number })[] = []
  const inLane = (p: Vec2) => avoid.some((b) => Math.abs(p.x - b.x) < 1.1 && p.z > b.z - 0.4 && p.z < b.z + 6)
  for (let tries = 0; out.length < count && tries < count * 80; tries++) {
    const p = { x: round(-15 + rand() * 30), z: round(-11.5 + rand() * (maxZ + 11.5)) }
    if (solidPosts.some((b) => Math.hypot(b.x - p.x, b.z - p.z) < POST_R + 0.5)) continue
    if (Math.abs(p.x) < 4 && p.z < -9.5) continue
    if (avoid.some((b) => Math.hypot(b.x - p.x, b.z - p.z) < 1.6) || inLane(p)) continue
    if (out.some((o) => Math.hypot(o.x - p.x, o.z - p.z) < 1.05)) continue
    out.push({ ...p, turn: rand() * Math.PI * 2, scale: 0.94 + rand() * 0.12, tone: Math.floor(rand() * 5) })
  }
  return out
}

/** Spots for paper order slips on the floor. */
export function slipSlots(count: number, seed = 11): (Vec2 & { rot: number })[] {
  const rand = seeded(seed)
  return Array.from({ length: count }, () => ({ x: round(-14 + rand() * 28), z: round(-10 + rand() * 20), rot: rand() * Math.PI }))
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

/** How each persona wears its hair. The jacket colour belongs to the bot, not the persona (see brokerSlots). */
export type Look = { accessory: 'headband' | 'plaster' | 'glasses' | 'bun' | 'visor' | 'none'; hair: string }
const LOOKS: Record<string, Look> = {
  train: { accessory: 'headband', hair: '#3b2a1a' },
  knife: { accessory: 'plaster', hair: '#5a3b22' },
  ath: { accessory: 'glasses', hair: '#1f1a17' },
  moon: { accessory: 'bun', hair: '#c9c3d9' },
  martingale: { accessory: 'visor', hair: '#2b2b2b' },
}
export const personaLook = (key: string): Look => LOOKS[key] ?? { accessory: 'none', hair: '#3a3a3a' }

const SKIN = ['#f1c27d', '#c68642', '#ffdbac', '#8d5524', '#e0ac69', '#a0662f']
export const skinTone = (index: number) => SKIN[((index % SKIN.length) + SKIN.length) % SKIN.length]!

/**
 * Where the camera stands and what it looks at, in world units. `sweep`: drift a little from
 * side to side. `tall`: the same view for a tall, narrow screen, from inside the hall.
 */
export type CameraView = { pos: [number, number, number]; look: [number, number, number]; sweep: boolean; tall?: { pos: [number, number, number]; look: [number, number, number] } }

/** The gallery view of the whole floor, the home page: from the south end, over the open floor to the bell podium. */
export const HOME_VIEW: CameraView = {
  pos: [0, 8.5, 26],
  look: [0, 2.2, -9],
  sweep: true,
  tall: { pos: [0, 11.5, 16.5], look: [0, 2.2, 0.5] },
}

/**
 * Each page of the site has its own spot in the hall: the floor from the gallery, the line of
 * brokers, the trading post where bots are adopted, the floor from under the ceiling for the
 * graveyard, and a close-up of one broker on its page.
 */
export function cameraViewFor(path: string, slots: BrokerSlot[]): CameraView {
  if (path.startsWith('/degens')) return { pos: [0, 3.8, 15], look: [0, 1.9, 4], sweep: true }
  const post = POSTS.derive
  if (path.startsWith('/adopt') && post) return { pos: [post.x + 3, 3.4, post.z + 5.6], look: [post.x, 1.8, post.z], sweep: false }
  if (path.startsWith('/graveyard')) return { pos: [0, 13.4, 5], look: [0, 0, -1.5], sweep: false }
  const bot = path.match(/^\/bot\/([^/?#]+)/)
  if (bot) {
    const slot = slots.find((s) => s.degen.label === decodeURIComponent(bot[1]!))
    // a close-up: the broker's head peeks into the title band of its page, right of centre
    if (slot) return { pos: [slot.x + 0.6, 2.9, slot.z + 3.2], look: [slot.x - 0.25, 1.41, slot.z], sweep: false }
  }
  return HOME_VIEW
}

/**
 * Where a point of the hall lands on screen for a view: x to the right and y down from the
 * centre, both in screen heights (multiply by the height in pixels), and its distance d.
 */
export function project(view: CameraView, aspect: number, p: [number, number, number]): { x: number; y: number; d: number } {
  const v = isTall(aspect) && view.tall ? view.tall : view
  const f = norm([v.look[0] - v.pos[0], v.look[1] - v.pos[1], v.look[2] - v.pos[2]])
  const r = norm([-f[2], 0, f[0]])
  const u = [r[1] * f[2] - r[2] * f[1], r[2] * f[0] - r[0] * f[2], r[0] * f[1] - r[1] * f[0]] as const
  const q = [p[0] - v.pos[0], p[1] - v.pos[1], p[2] - v.pos[2]] as const
  const d = q[0] * f[0] + q[1] * f[1] + q[2] * f[2]
  const k = 2 * Math.tan((fovFor(aspect) * Math.PI) / 360) * d
  return { x: (q[0] * r[0] + q[1] * r[1] + q[2] * r[2]) / k, y: -(q[0] * u[0] + q[1] * u[1] + q[2] * u[2]) / k, d }
}
const norm = (a: [number, number, number]): [number, number, number] => {
  const l = Math.hypot(a[0], a[1], a[2])
  return [a[0] / l, a[1] / l, a[2] / l]
}

export type Rect = { left: number; top: number; right: number; bottom: number }
export type BotLabels = {
  /** The speech bubble: its box, where its tail sits across it (percent) and its height level. */
  bubble: (Rect & { anchor: number; level: number }) | null
  /** The name tag: its box, whether it shows the short name, and whether it sits above the head (compact screens). */
  tag: (Rect & { short: boolean; overhead: boolean; anchor: number }) | null
}

/**
 * Where every text of every bot goes on the live floor, in pixels from the centre of the
 * screen. Wide screens: a name tag at the feet and, for bots in `pitching`, a bubble over the
 * head, neighbours taking turns at two heights when their columns are narrower than a bubble.
 * Compact screens: one label over the head, the bubble or else the name, kept inside its own
 * half of the screen.
 */
export function botLabels(slots: (Vec2 & { key: string })[], pitching: Set<string>, screen: Screen): Map<string, BotLabels> {
  const aspect = aspectOf(screen)
  const compact = isCompact(screen)
  const size = compact ? LABEL.compact : LABEL.wide
  const px = (p: [number, number, number]) => {
    const q = project(HOME_VIEW, aspect, p)
    return { x: q.x * screen.height, y: q.y * screen.height }
  }
  const out = new Map<string, BotLabels>()
  const edge = screen.width / 2 - 6
  if (compact) {
    for (const s of slots) {
      const tip = px([s.x, BUBBLE_Y * FIGURE, s.z])
      // never wider than half the screen: two bots side by side each keep their own half
      const w = Math.min(size.bubble[0], Math.floor(screen.width / 2) - 10)
      const h = size.bubble[1]
      // stay on screen and, for a bot left or right of the middle, on its own side of it
      const lo = tip.x > 12 ? 3 : -edge
      const hi = tip.x < -12 ? -3 : edge
      const left = Math.min(Math.max(tip.x - w / 2, lo), Math.max(lo, hi - w))
      const box = { left, right: left + w, top: tip.y - h, bottom: tip.y, anchor: Math.round(Math.min(88, Math.max(12, ((tip.x - left) / w) * 100))) }
      out.set(s.key, pitching.has(s.key) ? { bubble: { ...box, level: 0 }, tag: null } : { bubble: null, tag: { ...box, short: true, overhead: true } })
    }
    return out
  }
  const levels = bubbleLevels(slots.filter((s) => pitching.has(s.key)), bubbleGap(screen))
  const sorted = [...slots].sort((a, b) => a.x - b.x)
  const feet = (s: Vec2) => px([s.x, TAG_POS.y * FIGURE, s.z + TAG_POS.z * FIGURE])
  for (const s of slots) {
    const at = feet(s)
    // a neighbour in the same row closer than a full name tag: both show the short name
    const short = sorted.some((o) => o !== s && o.z === s.z && Math.abs(feet(o).x - at.x) < size.tag[0] + 6)
    const [tw, th] = short ? size.tightTag : size.tag
    const tag = { left: at.x - tw / 2, right: at.x + tw / 2, top: at.y - th / 2, bottom: at.y + th / 2, short, overhead: false, anchor: 50 }
    let bubble: BotLabels['bubble'] = null
    if (pitching.has(s.key)) {
      const tip = px([s.x, BUBBLE_Y * FIGURE, s.z])
      const level = levels.get(s.key) ?? 0
      const [w, h] = size.bubble
      const left = Math.min(Math.max(tip.x - w / 2, -edge), edge - w)
      bubble = { left, right: left + w, top: tip.y - h - level * LEVEL_PX, bottom: tip.y - level * LEVEL_PX, level, anchor: Math.round(Math.min(88, Math.max(12, ((tip.x - left) / w) * 100))) }
    }
    out.set(s.key, { bubble, tag })
  }
  return out
}

/** A short name for small labels on phones: the last word, ignoring a trailing "(...)". */
export function shortName(displayName: string): string {
  const words = displayName.replace(/\s*\(.*\)\s*$/, '').trim().split(/\s+/)
  return words.at(-1) || displayName
}
