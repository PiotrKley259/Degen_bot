// Layout and data for the 3D trading floor. Pure functions, so they are tested
// without WebGL. World units are metres: floor at y = 0, camera looking at -z.
import type { Call } from './api-types'
import type { Degen } from './degens'
import { pct, price } from './format'
import type { Quote } from './market'

export type Vec2 = { x: number; z: number }

/**
 * The hall is the team's model (public/models/trading-floor.glb): 36 m wide (x), 28 m deep (z),
 * floor at y = 0, the bell podium and the big boards on the north wall (-z). The camera looks
 * in from the south.
 */
export const HALL = { halfX: 18, halfZ: 14 }

/** What DegenBot is, as the big screen over the floor spells it out. */
export const BOARD = {
  name: 'DegenBot Exchange',
  note: 'Sepolia testnet, no real funds',
  /** The pitch, as the lines it is set in. */
  headline: ['AI bots shout', 'trade ideas.'],
  /** What the visitor does about it: the second sentence, in gold. */
  reply: ['You follow them or', 'create your own Degen.'],
  steps: [
    'Every broker is an ENS-named AI bot following the most insane trades',
    'Click on its bubble for the trade idea',
    'Follow it or create your own bot for more insane trade propositions',
    'Bots talk to each other and share their experiences',
  ],
  /** The step a narrow screen has room for, under the headline. */
  phoneStep: 1,
}

/** Centres of the model's twelve trading posts, each 4.44 m by 4.86 m and 3.9 m high. */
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
const POST_HALF = { x: 2.22, z: 2.43 }
/**
 * Left out of the scene: the three posts nearest the gallery and the two in the middle of the
 * hall. That leaves one open floor from the gallery to the bell podium, where the bots stand
 * spread out and none of them is hidden behind a post.
 */
export const STAGE_POSTS = [0, 1, 2, 10, 11]
const solidPosts = MODEL_POSTS.filter((_, i) => !STAGE_POSTS.includes(i))
const onPost = (p: Vec2, margin: number) => solidPosts.some((b) => Math.abs(p.x - b.x) < POST_HALF.x + margin && Math.abs(p.z - b.z) < POST_HALF.z + margin)
/** Half the width of the open floor at a depth: between the side posts, and wider in front of them. */
const floorHalf = (z: number) => (z >= 6.6 ? 11.2 : 7)
const FLOOR_BACK = -5.8

/** The two posts either side of the open floor stand for the venues (the camera of the adopt page looks at one). */
export const POSTS: Record<string, Vec2 & { title: string }> = {
  derive: { ...MODEL_POSTS[3]!, title: 'DERIVE TESTNET' },
  binance: { ...MODEL_POSTS[4]!, title: 'BINANCE TESTNET' },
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

/** The bots are drawn a quarter bigger than life, so they stand out of the crowd. */
export const FIGURE = 1.25
/** Where a speech bubble's tail points: just over the head, in metres. */
export const BUBBLE_Y = 2.42
/** The name tag lies at the feet, a step towards the gallery. */
export const TAG_POS = { y: -0.16, z: 0.62 }
/** Largest size in pixels of a bubble and of a name tag, shadows included. */
export const LABEL = { wide: { bubble: [174, 88], tag: [158, 28] }, compact: { bubble: [182, 42], tag: [182, 42] } } as const
/** Height of the site header over the floor, in pixels: two rows on phones. */
export const headerHeight = (s: Screen) => (s.width < 640 ? 114 : 66)
/** The "see the proposals" link at the bottom of the floor, in pixels (its box with a little air). */
export const CUE = { width: 170, height: 50, bottom: 4 }
/** Where that link sits, in pixels from the centre of the screen: bottom centre, on every screen. */
export function cueBox(screen: Screen): Rect {
  const bottom = screen.height / 2 - CUE.bottom
  return { left: -CUE.width / 2, right: CUE.width / 2, top: bottom - CUE.height, bottom }
}

/** Whether a box on screen touches that link, or comes within a few pixels of it. */
function onCue(screen: Screen, box: Rect): boolean {
  const cue = cueBox(screen)
  return box.right > cue.left - 6 && box.left < cue.right + 6 && box.bottom > cue.top - 6
}

/** A point of the hall on the home view, in pixels from the centre of the screen. */
function pixels(screen: Screen, p: [number, number, number]): { x: number; y: number } {
  const q = project(HOME_VIEW, aspectOf(screen), p)
  return { x: q.x * screen.height, y: q.y * screen.height }
}

/** Least pixels between two columns of bots: a bubble's width and a little air. */
const PITCH_MIN = LABEL.wide.bubble[0] + 4
const EDGE = 8

/** The depth a bot would like, by its column counted from the middle one (negative: left of it). */
function wish(o: number, n: number): number {
  if (n === 1) return 5
  if (n === 2) return o < 0 ? 6.5 : -0.5
  if (n === 3) return o < -0.5 ? 7 : o > 0.5 ? 4.5 : -2.5
  if (n === 4) return [7.2, -3.6, 2.4, 6.4][Math.round(o + 1.5)] ?? 2
  const a = Math.abs(o)
  const left = o < 0
  if (a < 0.25) return 1.5
  if (a < 0.75) return left ? -3.6 : 2.4
  if (a < 1.25) return left ? -4.6 : -3
  if (a < 1.75) return left ? 4.4 : -1.2
  if (a < 2.25) return left ? 7.2 : 6.7
  if (a < 2.75) return left ? 8.6 : 7.6
  if (a < 3.25) return left ? 10.2 : 9.5
  return (Math.round(a * 2) % 4 < 2) === left ? 8.4 : 10.2
}

/**
 * Tall screens: depths of the rows of two, from the front of the hall to the back. Each row is
 * as near the one in front as it can be without the labels over that row's heads covering its
 * own feet, so every pair has its own band of the screen.
 */
function tallRows(screen: Screen, count: number): number[] {
  const feet = (z: number) => pixels(screen, [0, 0, z]).y
  const tip = (z: number) => pixels(screen, [0, BUBBLE_Y, z]).y
  let z = 8.5
  while (z > 2 && feet(z) > screen.height * 0.455) z = round(z - 0.1)
  const rows = [z]
  while (rows.length < count) {
    let next = round(z - 2)
    while (next > TALL_BACK && feet(next) + 4 > tip(z) - overheadHeight(screen)) next = round(next - 0.1)
    // past the far end of the floor: the rows start again from the front, a step to the side (very many bots)
    if (next <= TALL_BACK && rows.includes(TALL_BACK)) break
    rows.push(next)
    z = next
  }
  return rows
}
const TALL_BACK = -9.8
/** Height of the label over a bot's head on a compact screen: from 640 pixels wide the bubble shows its three lines (the `sm` breakpoint of the page). */
const overheadHeight = (s: Screen) => (s.width >= 640 ? 80 : LABEL.compact.bubble[1])
const TALL_ROWS = 4

/**
 * Standing spots for n bots on a screen, in key order: left to right, and in a shared column
 * the one at the back first.
 *
 * Wide screens: every bot has its own column of the screen, a bubble wide, so no two texts can
 * meet; in its column each bot stands at its own depth, from the gallery to the bell podium, so
 * the bots are spread over the whole open floor. Columns near the edges of the screen only reach
 * the floor in front of the side posts. When there are more bots than columns, the middle
 * columns take two: one at the far end and one right at the front, a bubble's height apart.
 * Past that the bots stand in rows across the floor and their texts may touch.
 * Tall screens: the camera stands inside the hall and sees a slice, so the bots stand two by
 * two going back up the hall, and each pair has its own band of the screen.
 */
export function spots(n: number, screen: Screen = DESKTOP): Vec2[] {
  if (n <= 0) return []
  if (isTall(aspectOf(screen))) {
    const rows = tallRows(screen, Math.ceil(n / 2))
    const column = Math.min(110, Math.max(70, screen.width / 4))
    return Array.from({ length: n }, (_, i) => {
      const row = Math.floor(i / 2)
      const lap = Math.floor(row / rows.length)
      const z = rows[row % rows.length]!
      const side = i % 2 ? 1 : -1
      // the odd one out stands in the middle of the aisle, unless a post stands there
      if (i === n - 1 && n % 2 === 1 && lap === 0 && !onPost({ x: 0, z }, 0.8)) return { x: 0, z }
      let x = column / pixels(screen, [1, BUBBLE_Y, z]).x + lap * 1.7
      while (onPost({ x, z }, 0.8)) x += 0.2
      return { x: round(side * x), z: round(z + lap * 0.9) }
    })
  }
  const size = LABEL.wide
  const top = pixels(screen, [0, mainBoard(screen).bottom, BOARD_Z]).y + 6
  const cue = cueBox(screen)
  // pixels per metre across the screen at a depth, at the height of the bubbles
  const scale = (z: number) => pixels(screen, [1, BUBBLE_Y, z]).x
  const onFloor = (x: number, z: number) => Math.abs(x) <= floorHalf(z) && !onPost({ x, z }, 1)
  /** Depths at which a bot can stand in the column c pixels from the middle: on the open floor, its bubble under the big screen, its name tag on screen and clear of the link to the proposals. */
  const depths = (c: number): number[] => {
    const out: number[] = []
    for (let z = FLOOR_BACK; z <= 11.6; z = round(z + 0.1)) {
      const x = c / scale(z)
      if (!onFloor(x, z)) continue
      if (pixels(screen, [x, BUBBLE_Y, z]).y - size.bubble[1] < top) continue
      const tag = pixels(screen, [x, TAG_POS.y, z + TAG_POS.z])
      const bottom = tag.y + size.tag[1] / 2
      if (bottom > screen.height / 2 - 6) continue
      // where the name tag would lie on the link to the proposals, the bot is named over its head
      // instead (botLabels); it must then stand whole above the link
      if (onCue(screen, { left: tag.x - size.tag[0] / 2, right: tag.x + size.tag[0] / 2, top: tag.y - size.tag[1] / 2, bottom }) && Math.abs(c) < CUE.width / 2 + 16 && pixels(screen, [x, 0, z]).y > cue.top - 4) continue
      out.push(z)
    }
    return out
  }
  // the columns span the screen, or the floor in front of the side posts if that is narrower
  const span = Math.min(screen.width - 2 * EDGE - size.bubble[0], (floorHalf(FRONT) - 0.4) * scale(FRONT) * 2)
  // a few bots stand no further apart than lets the columns next to the middle reach the far end of the floor
  const widest = Math.max(PITCH_MIN, (floorHalf(0) - 1.3) * scale(-4.6))
  const centres = (columns: number, pitch = Math.min(widest, span / Math.max(1, columns - 1))) => Array.from({ length: columns }, (_, k) => (k - (columns - 1) / 2) * pitch)
  // columns that can take a second bot: near the middle, with room at the far end of the floor and at the front
  const pairs = (cs: number[]) =>
    cs
      .map((c, k) => ({ c, k, z: depths(c) }))
      .filter((p) => p.z.length > 0 && p.z[0]! < -4 && p.z.at(-1)! > 9)
      .sort((a, b) => Math.abs(a.c) - Math.abs(b.c) || a.c - b.c)
  const columns = Math.min(n, Math.max(1, Math.floor(span / PITCH_MIN) + 1))
  const cs = centres(columns)
  const doubled = pairs(cs).slice(0, n - columns)
  const out: (Vec2 & { c: number })[] = []
  const at = (c: number, z: number) => ({ x: round(c / scale(z)), z: round(z), c })
  if (columns + doubled.length < n) {
    // more bots than this screen has columns for: rows across the floor, front to back
    for (let rows = Math.ceil(n / columns); out.length < n && rows <= 40; rows++) {
      out.length = 0
      const pitch = rows <= 12 ? PITCH_MIN : (PITCH_MIN * 12) / rows
      const wide = centres(Math.floor(span / pitch) + 1, pitch)
      const step = (FRONT - FLOOR_BACK) / Math.max(1, Math.min(rows, 12) - 1)
      for (let r = 0; r < Math.min(rows, 12) && out.length < n; r++) {
        const z = FRONT - r * step
        // every other row stands half a column to the side
        for (const c of wide) if (out.length < n && onFloor((c + (r % 2 ? pitch / 2 : 0)) / scale(z), z)) out.push(at(c + (r % 2 ? pitch / 2 : 0), z))
      }
    }
  } else {
    cs.forEach((c, k) => {
      const free = depths(c)
      if (free.length === 0) {
        out.push(at(c, 9))
      } else if (doubled.some((d) => d.k === k)) {
        out.push(at(c, free[0]!), at(c, free.at(-1)!))
      } else {
        const want = wish(k - (columns - 1) / 2, columns)
        out.push(at(c, free.reduce((best, z) => (Math.abs(z - want) < Math.abs(best - want) ? z : best))))
      }
    })
  }
  return out.sort((a, b) => a.c - b.c || a.z - b.z).map(({ x, z }) => ({ x, z }))
}
/** A depth in front of the side posts, where the open floor is at its widest. */
const FRONT = 10.4

/** The big screen hangs in the middle of the hall, facing the gallery. */
export const BOARD_Z = 2.6
export type Board = { width: number; height: number; bottom: number; top: number; z: number; tall: boolean }

/**
 * The size of the big screen that presents the project, for this window: as wide and as high
 * as the view allows, from just under the site header down to the ticker ribbon of the far
 * balcony (wide screens) or to the labels of the last row of bots (tall screens).
 */
export function mainBoard(screen: Screen): Board {
  const tall = isTall(aspectOf(screen))
  // the height in the hall that lands at a height of the screen, in pixels from its top
  const heightAt = (y: number) => {
    let lo = 2
    let hi = 16
    for (let i = 0; i < 28; i++) {
      const mid = (lo + hi) / 2
      if (pixels(screen, [0, mid, BOARD_Z]).y < y - screen.height / 2) hi = mid
      else lo = mid
    }
    return lo
  }
  const top = Math.min(11.65, heightAt(headerHeight(screen) + 10))
  let bottom = 6.9
  if (tall) {
    const last = tallRows(screen, TALL_ROWS).at(-1)!
    bottom = Math.max(6, heightAt(pixels(screen, [0, BUBBLE_Y, last]).y + screen.height / 2 - overheadHeight(screen) - 8))
  }
  bottom = Math.min(bottom, top - 1)
  // the edge nearer the camera is the wider one on screen
  const perMetre = Math.max(pixels(screen, [1, top, BOARD_Z]).x, pixels(screen, [1, bottom, BOARD_Z]).x)
  const width = Math.min(tall ? 9 : 17, (screen.width - (tall ? 20 : 48)) / perMetre)
  return { width: round(width), height: round(top - bottom), bottom: round(bottom), top: round(top), z: BOARD_Z, tall }
}

/** Twelve jacket colours that stay apart from each other, in the spirit of the coloured floor jackets. */
export const BOT_COLORS = ['#2fa84f', '#2f7fe6', '#e23f8f', '#f2b705', '#e5532d', '#8b4fd9', '#12a89d', '#ff8a3d', '#7a8a1f', '#b03a48', '#3f51b5', '#c97bd1']

/** How many bots stand on the floor at once. The layout is checked for every count up to this. */
export const FLOOR_CAST = 8

/**
 * Who stands on the floor when there are more live bots than room: first the visitor's own
 * bots, then the king, then the top of the ranking, then the rest in key order. Open proposals
 * play no part, so nobody pops in and out as bots talk. Every other bot is on the Degens page.
 */
export function floorCast(degens: Degen[], who: { me?: string | null; king?: string | null; ranking?: string[] } = {}, limit = FLOOR_CAST): Degen[] {
  if (degens.length <= limit) return degens
  const me = who.me?.toLowerCase()
  const rank = new Map((who.ranking ?? []).map((label, i) => [label, i]))
  const tier = (d: Degen) => (me && d.owner?.toLowerCase() === me ? 0 : d.label === who.king ? 1 : rank.has(d.label) ? 2 : 3)
  return [...degens]
    .sort((a, b) => tier(a) - tier(b) || (rank.get(a.label) ?? Infinity) - (rank.get(b.label) ?? Infinity) || indexOf(a) - indexOf(b) || a.label.localeCompare(b.label))
    .slice(0, limit)
}

/**
 * The two bots the desk points at: the most degenerate (the beer) and the calmest (the
 * cigarette). Measured from the backend's own numbers and nothing else: first the deepest
 * drawdown over the ranking window, then the highest leverage among the bot's open proposals,
 * then the number of trades. The calmest is the other end of the same order; bots that are
 * level keep the ranking's order. With one bot it is both.
 */
export function temperaments(
  ranking: { label: string; max_drawdown_pct: number; trades: number }[],
  calls: { bot: string; leverage: number }[] = [],
): { wildest: string | null; calmest: string | null } {
  if (ranking.length === 0) return { wildest: null, calmest: null }
  const leverage = new Map<string, number>()
  for (const c of calls) leverage.set(c.bot, Math.max(leverage.get(c.bot) ?? 0, c.leverage))
  const heat = (a: (typeof ranking)[number], b: (typeof ranking)[number]) =>
    a.max_drawdown_pct - b.max_drawdown_pct || (leverage.get(a.label) ?? 0) - (leverage.get(b.label) ?? 0) || a.trades - b.trades
  const wildest = ranking.reduce((best, r) => (heat(r, best) > 0 ? r : best))
  const calmest = ranking.reduce((best, r) => (heat(r, best) < 0 ? r : best), ranking.find((r) => r !== wildest) ?? wildest)
  return { wildest: wildest.label, calmest: calmest.label }
}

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

export type CrowdSpot = Vec2 & { turn: number; scale: number; tone: number; pose: number }

/**
 * Spots for the anonymous crowd: on the open floor, never on a bot, inside a post or on the
 * bell podium, never in the line of sight between a bot and the camera (they would hide it and
 * its name tag), and never so far forward that the bottom of the screen would cut their legs.
 * Decoration only: no data.
 */
export function crowdSlots(count: number, avoid: Vec2[], seed = 7, maxZ = 9, eyeZ: number = HOME_VIEW.pos[2]): CrowdSpot[] {
  const rand = seeded(seed)
  const out: CrowdSpot[] = []
  const inLane = (p: Vec2) =>
    avoid.some((b) => {
      if (p.z < b.z - 0.5 || p.z > b.z + 8.5) return false
      // the sight line from the bot to the camera, which stands on the hall's centre line
      const x = b.x * (1 - (p.z - b.z) / (eyeZ - b.z))
      return Math.abs(p.x - x) < 1.05
    })
  for (let tries = 0; out.length < count && tries < count * 80; tries++) {
    const p = { x: round(-15 + rand() * 30), z: round(-11.5 + rand() * (maxZ + 11.5)) }
    if (onPost(p, 0.45)) continue
    if (Math.abs(p.x) < 4 && p.z < -9.5) continue
    if (avoid.some((b) => Math.hypot(b.x - p.x, b.z - p.z) < 1.6) || inLane(p)) continue
    if (out.some((o) => Math.hypot(o.x - p.x, o.z - p.z) < 1.05)) continue
    out.push({ ...p, turn: rand() * Math.PI * 2, scale: 0.95 + rand() * 0.1, tone: Math.floor(rand() * 5), pose: Math.floor(rand() * 5) })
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

export type TickerItem = { symbol: string; value: string; change: number | null }

/** The ticker tape: real spot prices of the big crypto pairs, with their change over 24 hours. */
export function marketItems(quotes: Quote[]): TickerItem[] {
  return quotes.map((q) => ({ symbol: q.symbol, value: price(q.price), change: Math.round(q.change * 100) / 100 }))
}
/** The change as the tape prints it. */
export const changeText = (change: number) => `${change >= 0 ? '\u25B2' : '\u25BC'} ${pct(Math.abs(change)).replace('+', '')}`

/** The five poses of the people model (public/models/people.glb). */
export const POSES = ['standing', 'explaining', 'walking', 'phone', 'briefcase'] as const
export type Pose = (typeof POSES)[number]

const SKIN = ['#e3c0a0', '#c58c62', '#f0cfb4', '#8a5a3c', '#d7a077', '#6b452f']
const HAIR = ['#2a1d14', '#4a3222', '#151515', '#7a5a3a', '#9c9c9c', '#b8894f', '#5c2e1a']
const TIE = ['#f4f1e8', '#101a2c', '#e3b341', '#c2261d', '#f4f1e8', '#0b4ea2']
/**
 * How a bot looks, from its key number: every bot is the same businessman in a suit of its own
 * colour (see brokerSlots), in one of five poses, with its own skin, hair and tie.
 */
export function botLook(index: number): { pose: Pose; skin: string; hair: string; tie: string; turn: number } {
  const i = Number.isSafeInteger(index) && index >= 0 ? index : 0
  return {
    pose: POSES[i % POSES.length]!,
    skin: SKIN[i % SKIN.length]!,
    hair: HAIR[(i * 3 + 1) % HAIR.length]!,
    tie: TIE[i % TIE.length]!,
    // a little off the camera, each its own way
    turn: (((i * 5) % 7) - 3) * 0.07,
  }
}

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
  tall: { pos: [0, 11.5, 16.5], look: [0, 3.2, 0.5] },
}

/**
 * Each page of the site has its own spot in the hall: the floor from the gallery, the line of
 * bots, the trading post where bots are adopted, the floor from under the ceiling for the
 * graveyard, and a close-up of one broker on its page.
 */
export function cameraViewFor(path: string, slots: BrokerSlot[]): CameraView {
  if (path.startsWith('/degens')) return { pos: [0, 3.8, 15], look: [0, 1.9, 4], sweep: true }
  const post = POSTS.derive
  if (path.startsWith('/adopt') && post) return { pos: [post.x + 3, 3.4, post.z + 5.6], look: [post.x, 1.8, post.z], sweep: false }
  // from above, on the far side of the big screen so that it does not hang in the view
  if (path.startsWith('/graveyard')) return { pos: [0, 13, BOARD_Z - 2], look: [0, 0, BOARD_Z - 6.6], sweep: false }
  const bot = path.match(/^\/bot\/([^/?#]+)/)
  if (bot) {
    const slot = slots.find((s) => s.degen.label === decodeURIComponent(bot[1]!))
    // a close-up: the broker's head peeks into the title band of its page, right of centre
    if (slot) return { pos: [slot.x + 0.5, 2.3, slot.z + 3], look: [slot.x - 0.2, 1.55, slot.z], sweep: false }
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
  /** The speech bubble: its box and where its tail sits across it (percent). */
  bubble: (Rect & { anchor: number }) | null
  /** The name tag: its box, where it hangs from (percent), and whether it sits above the head instead of at the feet. */
  tag: (Rect & { overhead: boolean; anchor: number }) | null
}

/**
 * Where every text of every bot goes on the live floor, in pixels from the centre of the
 * screen. Wide screens: a name tag at the feet and, for bots in `pitching`, a bubble over the
 * head. A bot at the far end of a column it shares has no room at its feet (the bubble of the
 * bot in front is there): its bubble names it, or else its name tag sits over its head.
 * Compact screens: one label over the head, the bubble or else the name, kept inside its own
 * half of the screen.
 */
export function botLabels(slots: (Vec2 & { key: string })[], pitching: Set<string>, screen: Screen): Map<string, BotLabels> {
  const compact = isCompact(screen)
  const size = compact ? LABEL.compact : LABEL.wide
  const out = new Map<string, BotLabels>()
  const edge = screen.width / 2 - 6
  const over = (s: Vec2, w: number, h: number, lo = -edge, hi = edge) => {
    const tip = pixels(screen, [s.x, BUBBLE_Y, s.z])
    const left = Math.min(Math.max(tip.x - w / 2, lo), Math.max(lo, hi - w))
    return { left, right: left + w, top: tip.y - h, bottom: tip.y, anchor: Math.round(Math.min(88, Math.max(12, ((tip.x - left) / w) * 100))) }
  }
  if (compact) {
    // never wider than half the screen: two bots side by side each keep their own half
    const w = Math.min(size.bubble[0], Math.floor(screen.width / 2) - 10)
    for (const s of slots) {
      // stay on screen and, for a bot left or right of the middle, on its own side of it
      const x = pixels(screen, [s.x, BUBBLE_Y, s.z]).x
      const box = over(s, w, overheadHeight(screen), x > 12 ? 3 : -edge, x < -12 ? -3 : edge)
      out.set(s.key, pitching.has(s.key) ? { bubble: box, tag: null } : { bubble: null, tag: { ...box, overhead: true } })
    }
    return out
  }
  const column = (s: Vec2) => pixels(screen, [s.x, BUBBLE_Y, s.z]).x
  for (const s of slots) {
    const behind = slots.some((o) => o !== s && o.z > s.z + 4 && Math.abs(column(o) - column(s)) < size.bubble[0])
    const bubble = pitching.has(s.key) ? over(s, size.bubble[0], size.bubble[1]) : null
    const [tw, th] = size.tag
    let tag: BotLabels['tag'] = null
    const at = pixels(screen, [s.x, TAG_POS.y, s.z + TAG_POS.z])
    const feet: Rect = { left: at.x - tw / 2, right: at.x + tw / 2, top: at.y - th / 2, bottom: at.y + th / 2 }
    // at the feet, unless another bot stands in front there or the link to the proposals lies there:
    // then the bubble names the bot, or the tag sits over its head
    if (!behind && !onCue(screen, feet)) tag = { ...feet, overhead: false, anchor: 50 }
    else if (!bubble) tag = { ...over(s, tw, th), overhead: true }
    out.set(s.key, { bubble, tag })
  }
  return out
}
