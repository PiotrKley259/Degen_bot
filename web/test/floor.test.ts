// Layout of the 3D floor: bots spread over the open floor, texts that never meet, a big
// screen that fits the window, a crowd that hides nobody, and a tape of real quotes only.
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import type { Call, CallsResponse } from '../lib/api-types'
import { plainName, type Degen } from '../lib/degens'
import {
  FLOOR_CAST,
  floorCast,
  BOARD_Z,
  BOT_COLORS,
  botLabels,
  botLook,
  brokerSlots,
  BUBBLE_Y,
  cameraViewFor,
  changeText,
  crowdSlots,
  cueBox,
  headerHeight,
  HOME_VIEW,
  isCompact,
  isTall,
  latestOpenCallPerBot,
  mainBoard,
  marketItems,
  MODEL_POSTS,
  POSES,
  project,
  spots,
  STAGE_POSTS,
  temperaments,
  type Rect,
} from '../lib/floor'
import { COINS, fromBinance, fromCoinGecko } from '../lib/market'

const json = <T,>(p: string) => JSON.parse(readFileSync(new URL(`../../shared/api/${p}`, import.meta.url), 'utf8')) as T

function degen(label: string, index: number, venue: string): Degen {
  return {
    label,
    name: `${label}.degenbots.eth`,
    displayName: label,
    persona: { key: 'train', name: label, gen: 1, parent: null },
    venue,
    status: 'alive',
    owner: null,
    ens: { label, name: `${label}.degenbots.eth`, address: '0x0', status: 'alive', resolver: '0x0', agent_id: null, records: { 'degen-index': String(index) }, data: {} },
    live: undefined,
  } as unknown as Degen
}

const fleet = (n: number) => Array.from({ length: n }, (_, i) => degen(`bot${i}`, i, i % 3 === 0 ? 'binance' : i % 3 === 1 ? 'derive' : 'somewhere'))

const SCREENS: [number, number][] = [
  [1440, 900],
  [1280, 720],
  [1920, 1080],
  [1024, 768],
  [820, 1180],
  [390, 844],
  [360, 640],
]
const WIDE = SCREENS.filter(([w, h]) => !isCompact({ width: w, height: h }))
const overlap = (a: Rect, b: Rect) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom
const standing = MODEL_POSTS.filter((_, i) => !STAGE_POSTS.includes(i))
const inPost = (p: { x: number; z: number }, margin: number) => standing.some((b) => Math.abs(p.x - b.x) < 2.22 + margin && Math.abs(p.z - b.z) < 2.43 + margin)
/** A point of the hall in pixels from the centre of the screen. */
const px = (width: number, height: number, p: [number, number, number]) => {
  const q = project(HOME_VIEW, width / height, p)
  return { x: q.x * height, y: q.y * height }
}

describe('bot spots', () => {
  it('stands the bots left to right in key order', () => {
    const slots = brokerSlots([degen('b', 5, 'binance'), degen('a', 2, 'derive'), degen('c', 9, 'derive')])
    expect(slots.map((s) => s.degen.label)).toEqual(['a', 'b', 'c'])
    expect(slots[0]!.x).toBeLessThan(slots[1]!.x)
    expect(slots[1]!.x).toBeLessThan(slots[2]!.x)
  })

  it('spreads them over the floor: from the front of the hall to the far end, not in one row', () => {
    for (const [width, height] of WIDE) {
      for (let n = 4; n <= 8; n++) {
        const at = spots(n, { width, height })
        const depths = at.map((s) => s.z)
        const where = `${width}x${height}, ${n} bots`
        expect(Math.max(...depths) - Math.min(...depths), where).toBeGreaterThan(7)
        // no depth holds most of them
        for (const z of depths) expect(depths.filter((o) => Math.abs(o - z) < 1.5).length, where).toBeLessThanOrEqual(Math.ceil(n / 2))
        expect(depths.filter((z) => z < 1).length, where).toBeGreaterThanOrEqual(1)
        expect(depths.filter((z) => z > 5).length, where).toBeGreaterThanOrEqual(1)
      }
    }
  })

  it('never puts two bots on the same spot or inside a trading post, up to a crowded floor', () => {
    for (const screen of [{ width: 1440, height: 900 }, { width: 390, height: 844 }]) {
      const slots = brokerSlots(fleet(40), screen)
      expect(slots.length).toBe(40)
      for (const a of slots) for (const b of slots) if (a !== b) expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeGreaterThan(0.9)
    }
    for (const [width, height] of SCREENS) for (let n = 1; n <= 8; n++) for (const s of spots(n, { width, height })) expect(inPost(s, 0.3), `${width}x${height}, ${n} bots at ${s.x}, ${s.z}`).toBe(false)
  })

  it('hides no bot behind a trading post', () => {
    const eye = HOME_VIEW.pos
    for (const [width, height] of WIDE) {
      for (let n = 1; n <= 8; n++) {
        for (const s of spots(n, { width, height })) {
          // walk the sight lines to the feet and to the head
          for (const y of [0, 2.2]) {
            for (let t = 0.02; t < 0.98; t += 0.01) {
              const p = { x: eye[0] + (s.x - eye[0]) * t, y: eye[1] + (y - eye[1]) * t, z: eye[2] + (s.z - eye[2]) * t }
              if (p.y < 3.9) expect(inPost(p, 0), `${width}x${height}, ${n} bots at ${s.x}, ${s.z}`).toBe(false)
            }
          }
        }
      }
    }
  })

  it('gives every bot its own colour, and a look from its key', () => {
    for (const n of [1, 6, BOT_COLORS.length]) expect(new Set(brokerSlots(fleet(n)).map((s) => s.color)).size).toBe(n)
    // two bots whose keys would land on the same colour still differ
    const pair = brokerSlots([degen('a', 3, 'derive'), degen('b', 3 + BOT_COLORS.length, 'derive')])
    expect(pair[0]!.color).not.toBe(pair[1]!.color)
    // neighbours in key order stand in different poses
    for (let i = 0; i < 12; i++) expect(botLook(i).pose).not.toBe(botLook(i + 1).pose)
    expect(new Set(Array.from({ length: 5 }, (_, i) => botLook(i).pose)).size).toBe(POSES.length)
    expect(botLook(Number.NaN)).toEqual(botLook(0))
  })

  it('keeps every text of every bot clear of the others, of the big screen and of the link to the proposals, and on screen', () => {
    for (const [width, height] of SCREENS) {
      const screen = { width, height }
      const board = mainBoard(screen)
      const boardBottom = px(width, height, [0, board.bottom, BOARD_Z]).y
      const boardHalf = px(width, height, [board.width / 2, board.bottom, BOARD_Z]).x
      const cue = cueBox(screen)
      for (let n = 1; n <= 8; n++) {
        // every bot pitching, nobody pitching, and every other bot pitching
        for (const who of [() => true, () => false, (i: number) => i % 2 === 0]) {
          const slots = brokerSlots(fleet(n), screen).map((s) => ({ key: s.degen.label, x: s.x, z: s.z }))
          const labels = botLabels(slots, new Set(slots.filter((_, i) => who(i)).map((s) => s.key)), screen)
          const rects = [...labels].flatMap(([key, l]) => [l.bubble && { key, kind: 'bubble', ...l.bubble }, l.tag && { key, kind: 'tag', ...l.tag }].filter((r) => !!r))
          expect(rects.length).toBeGreaterThanOrEqual(n)
          // every bot is named somewhere: by its bubble or by its tag
          for (const [key, l] of labels) expect(!!l.bubble || !!l.tag, `${width}x${height}, ${n} bots, ${key} has a label`).toBe(true)
          for (const a of rects) {
            const where = `${width}x${height}, ${n} bots, ${a.kind} of ${a.key}`
            expect(a.left, where).toBeGreaterThanOrEqual(-width / 2)
            expect(a.right, where).toBeLessThanOrEqual(width / 2)
            expect(a.top, where).toBeGreaterThanOrEqual(-height / 2 + headerHeight(screen))
            expect(a.bottom, where).toBeLessThanOrEqual(height / 2)
            if (a.left < boardHalf && a.right > -boardHalf) expect(a.top, `${where} under the big screen`).toBeGreaterThanOrEqual(boardBottom)
            expect(overlap(a, cue), `${where} over the link to the proposals`).toBe(false)
            for (const b of rects) if (a !== b) expect(overlap(a, b), `${where} over ${b.kind} of ${b.key}`).toBe(false)
          }
          // no bubble or tag lies over another bot's body either
          for (const s of slots) {
            const head = px(width, height, [s.x, 2.24, s.z])
            const feet = px(width, height, [s.x, 0, s.z])
            const body: Rect = { left: feet.x - 9, right: feet.x + 9, top: head.y, bottom: feet.y }
            if (!isCompact(screen)) for (const a of rects) if (a.key !== s.key) expect(overlap(a, body), `${width}x${height}, ${n} bots, ${a.kind} of ${a.key} over ${s.key}`).toBe(false)
          }
        }
      }
    }
  })
})

describe('the big screen', () => {
  it('fills the top of the view: wide, under the header, above the bots, and far bigger than a poster', () => {
    for (const [width, height] of SCREENS) {
      const screen = { width, height }
      const b = mainBoard(screen)
      const where = `${width}x${height}`
      const topLeft = px(width, height, [-b.width / 2, b.top, BOARD_Z])
      const bottomRight = px(width, height, [b.width / 2, b.bottom, BOARD_Z])
      expect(topLeft.y + height / 2, where).toBeGreaterThanOrEqual(headerHeight(screen) + 4)
      expect(topLeft.x, where).toBeGreaterThanOrEqual(-width / 2 + 4)
      expect(bottomRight.x, where).toBeLessThanOrEqual(width / 2 - 4)
      // at least half the window's width, and a good share of its height
      expect(bottomRight.x - topLeft.x, where).toBeGreaterThan(width * 0.5)
      // (a small phone with four rows of bots under it leaves the least room)
      expect(bottomRight.y - topLeft.y, where).toBeGreaterThan(height * (b.tall ? 0.1 : 0.22))
      expect(b.tall).toBe(isTall(width / height))
    }
  })
})

describe('background crowd', () => {
  it('is stable and stays off the bots and the posts', () => {
    const bots = brokerSlots(fleet(8))
    const a = crowdSlots(60, bots)
    expect(crowdSlots(60, bots)).toEqual(a)
    expect(a.length).toBe(60)
    for (const c of a) {
      for (const b of bots) expect(Math.hypot(c.x - b.x, c.z - b.z)).toBeGreaterThanOrEqual(1.6)
      expect(inPost(c, 0.4)).toBe(false)
      expect(c.pose).toBeGreaterThanOrEqual(0)
      expect(c.pose).toBeLessThan(POSES.length)
    }
  })

  it('stands whole in the picture: nobody so near the gallery that the screen edge cuts their legs', () => {
    for (const [w, h] of SCREENS) {
      const aspect = w / h
      const bots = brokerSlots(fleet(6), { width: w, height: h })
      for (const c of [...crowdSlots(92, bots, 7, isTall(aspect) ? 8 : 9), ...bots]) {
        const feet = project(HOME_VIEW, aspect, [c.x, 0, c.z])
        // on screen across: then the feet are above the bottom edge
        if (Math.abs(feet.x) < aspect / 2) expect(feet.y, `${w}x${h} at ${c.x}, ${c.z}`).toBeLessThan(0.49)
      }
    }
  })

  it('hides no bot: nobody of the crowd stands between a bot and the camera', () => {
    for (const [w, h] of WIDE) {
      const bots = brokerSlots(fleet(7), { width: w, height: h })
      for (const c of crowdSlots(140, bots)) {
        const head = px(w, h, [c.x, 1.9, c.z])
        const feet = px(w, h, [c.x, 0, c.z])
        const person: Rect = { left: feet.x - 12, right: feet.x + 12, top: head.y, bottom: feet.y }
        for (const b of bots) {
          if (c.z <= b.z) continue
          const top = px(w, h, [b.x, 2.24, b.z])
          const base = px(w, h, [b.x, 0, b.z])
          expect(overlap(person, { left: base.x - 12, right: base.x + 12, top: top.y, bottom: base.y }), `${w}x${h}: ${c.x}, ${c.z} in front of ${b.degen.label}`).toBe(false)
        }
      }
    }
  })
})

describe('bubbles', () => {
  const calls = json<CallsResponse>('calls.get.response.example.json').calls

  it('shows the newest open call of each bot only', () => {
    const base = calls[0]!
    const older = { ...base, id: 'old', bot: 'chad', status: 'open', created_at: '2026-12-01T10:00:00Z' } as Call
    const newer = { ...base, id: 'new', bot: 'chad', status: 'open', created_at: '2026-12-02T10:00:00Z' } as Call
    const closed = { ...base, id: 'closed', bot: 'chad', status: 'stopped', created_at: '2026-12-03T10:00:00Z' } as Call
    expect(latestOpenCallPerBot([older, closed, newer]).get('chad')?.id).toBe('new')
  })

  it('points at the head of its bot', () => {
    const slots = brokerSlots(fleet(7)).map((s) => ({ key: s.degen.label, x: s.x, z: s.z }))
    const labels = botLabels(slots, new Set(slots.map((s) => s.key)), { width: 1440, height: 900 })
    for (const s of slots) {
      const b = labels.get(s.key)!.bubble!
      const tip = px(1440, 900, [s.x, BUBBLE_Y, s.z])
      expect(b.bottom).toBeCloseTo(tip.y, 5)
      expect(b.left + ((b.right - b.left) * b.anchor) / 100).toBeCloseTo(tip.x, 0)
    }
  })
})

describe('ticker tape', () => {
  it('prints real quotes only: what the market service priced, nothing else', () => {
    const binance = [
      { symbol: 'BTCUSDT', lastPrice: '49005.32000000', priceChangePercent: '-5.014' },
      { symbol: 'ETHUSDT', lastPrice: '2603.10', priceChangePercent: '1.2' },
      { symbol: 'NOPEUSDT', lastPrice: '1', priceChangePercent: '1' },
      { symbol: 'SOLUSDT', lastPrice: 'n/a', priceChangePercent: '3' },
    ]
    expect(fromBinance(binance)).toEqual([
      { symbol: 'BTC', price: 49005.32, change: -5.014 },
      { symbol: 'ETH', price: 2603.1, change: 1.2 },
    ])
    expect(fromBinance({ code: -1121, msg: 'Invalid symbol.' })).toEqual([])
    expect(fromCoinGecko({ bitcoin: { usd: 49000, usd_24h_change: -4.9 }, dogecoin: { usd: 0.1 } })).toEqual([{ symbol: 'BTC', price: 49000, change: -4.9 }])
    expect(fromCoinGecko(null)).toEqual([])
    expect(new Set(COINS.map(([s]) => s)).size).toBe(COINS.length)

    const items = marketItems(fromBinance(binance))
    expect(items).toEqual([
      { symbol: 'BTC', value: '49,005.3', change: -5.01 },
      { symbol: 'ETH', value: '2,603.1', change: 1.2 },
    ])
    expect(marketItems([])).toEqual([])
    expect(changeText(-5.01)).toBe('▼ 5.01%')
    expect(changeText(1.2)).toBe('▲ 1.20%')
  })
})

describe('camera', () => {
  it('gives each page its own spot, and a bot page looks at that bot', () => {
    const slots = brokerSlots(fleet(5))
    expect(cameraViewFor('/', slots)).toBe(HOME_VIEW)
    expect(cameraViewFor('/somewhere-else', slots)).toBe(HOME_VIEW)
    expect(cameraViewFor('/degens', slots)).not.toEqual(HOME_VIEW)
    const s0 = slots[0]!
    const v = cameraViewFor(`/bot/${s0.degen.label}`, slots)
    expect(v.look[2]).toBe(s0.z)
    expect(Math.abs(v.look[0] - s0.x)).toBeLessThan(2.5)
    expect(cameraViewFor('/bot/nobody-here', slots)).toBe(HOME_VIEW)
  })
})

describe('plain names', () => {
  it('drops the joke and keeps the name that ENS knows', () => {
    expect(plainName('Choo-Choo Chad', 'chad')).toBe('Chad')
    expect(plainName('Knife Catcher Kevin', 'kevin')).toBe('Kevin')
    expect(plainName('Top Signal Tina', 'tina')).toBe('Tina')
    expect(plainName('Double-or-Nothing Dave', 'dave')).toBe('Dave')
    expect(plainName('Moon Mommy', 'moonmommy')).toBe('Moon Mommy')
    // a name its owner chose is shown as given; the house's bracketed joke still goes
    expect(plainName('Captain Hook', 'hook7', true)).toBe('Captain Hook')
    expect(plainName('Maboy (Double-or-Nothing Dave)', 'maboy', true)).toBe('Maboy')
    expect(plainName('Captain Hook', 'hook7')).toBe('Hook7')
    expect(plainName('Demo Degen (Knife Catcher Kevin)', 'demo-degen')).toBe('Demo Degen')
    expect(plainName('Maboy (Double-or-Nothing Dave)', 'maboy')).toBe('Maboy')
    // a stage name that does not spell the label: the label, with capitals
    expect(plainName('Sir Loses-a-Lot', 'big-al')).toBe('Big Al')
    expect(plainName('', 'x')).toBe('X')
  })
})

describe('floorCast', () => {
  it('leaves a small fleet as it is', () => {
    const few = fleet(FLOOR_CAST)
    expect(floorCast(few)).toBe(few)
  })

  it('keeps the floor to its size among a thousand bots: the visitor\'s own, the king, then the ranking', () => {
    const many = fleet(1000).map((d, i) => (i === 700 || i === 900 ? { ...d, owner: '0xAbC' } : d))
    const cast = floorCast(many, { me: '0xabc', king: 'bot500', ranking: ['bot500', 'bot42', 'bot7'] })
    expect(cast).toHaveLength(FLOOR_CAST)
    expect(cast.slice(0, 5).map((d) => d.label)).toEqual(['bot700', 'bot900', 'bot500', 'bot42', 'bot7'])
    // the rest by key number, and the same answer every time
    expect(cast.slice(5).map((d) => d.label)).toEqual(['bot0', 'bot1', 'bot2'])
    expect(floorCast([...many].reverse(), { me: '0xabc', king: 'bot500', ranking: ['bot500', 'bot42', 'bot7'] }).map((d) => d.label)).toEqual(cast.map((d) => d.label))
  })
})

describe('the beer and the cigarette', () => {
  const row = (label: string, max_drawdown_pct: number, trades = 0) => ({ label, max_drawdown_pct, trades })

  it('points the beer at the deepest drawdown and the cigarette at the shallowest', () => {
    const picks = temperaments([row('kevin', 0.3, 1), row('dave', 4.2, 9), row('tina', 0.05, 2)])
    expect(picks).toEqual({ wildest: 'dave', calmest: 'tina' })
  })

  it('breaks a level drawdown by the leverage of open proposals, then by trades', () => {
    const ranking = [row('a', 0), row('b', 0), row('c', 0, 3)]
    expect(temperaments(ranking, [{ bot: 'b', leverage: 5 }, { bot: 'b', leverage: 2 }, { bot: 'c', leverage: 2 }])).toEqual({ wildest: 'b', calmest: 'a' })
    expect(temperaments(ranking)).toEqual({ wildest: 'c', calmest: 'a' })
  })

  it('never points both at the same bot when there are two, and handles one and none', () => {
    expect(temperaments([row('a', 0), row('b', 0)])).toEqual({ wildest: 'a', calmest: 'b' })
    expect(temperaments([row('solo', 1)])).toEqual({ wildest: 'solo', calmest: 'solo' })
    expect(temperaments([])).toEqual({ wildest: null, calmest: null })
  })
})
