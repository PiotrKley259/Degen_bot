// Layout of the 3D floor: stable spots, no collisions, bubbles that do not
// cover each other, and a ticker built only from the data it is given.
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import type { Call, CallsResponse, LeaderboardResponse } from '../lib/api-types'
import type { Degen } from '../lib/degens'
import { BOT_COLORS, botLabels, brokerSlots, bubbleLevels, cameraViewFor, crowdSlots, HOME_VIEW, isTall, MODEL_POSTS, project, shortName, STAGE_POSTS, latestOpenCallPerBot, tickerItems, type Rect } from '../lib/floor'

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
const overlap = (a: Rect, b: Rect) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom

describe('broker slots', () => {
  it('lines the brokers up left to right in key order', () => {
    const slots = brokerSlots([degen('b', 5, 'binance'), degen('a', 2, 'derive'), degen('c', 9, 'derive')])
    expect(slots.map((s) => s.degen.label)).toEqual(['a', 'b', 'c'])
    expect(slots[0]!.x).toBeLessThan(slots[1]!.x)
    expect(slots[1]!.x).toBeLessThan(slots[2]!.x)
  })

  it('never puts two brokers on the same spot or inside a trading post, up to a crowded floor', () => {
    for (const screen of [{ width: 1440, height: 900 }, { width: 390, height: 844 }]) {
      const slots = brokerSlots(fleet(40), screen)
      for (const a of slots) for (const b of slots) if (a !== b) expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeGreaterThan(1.4)
    }
    const standing = MODEL_POSTS.filter((_, i) => !STAGE_POSTS.includes(i))
    for (const s of brokerSlots(fleet(8))) for (const p of standing) expect(Math.hypot(s.x - p.x, s.z - p.z)).toBeGreaterThan(2.6)
  })

  it('gives every bot its own colour', () => {
    for (const n of [1, 6, BOT_COLORS.length]) expect(new Set(brokerSlots(fleet(n)).map((s) => s.color)).size).toBe(n)
    // two bots whose keys would land on the same colour still differ
    const pair = brokerSlots([degen('a', 3, 'derive'), degen('b', 3 + BOT_COLORS.length, 'derive')])
    expect(pair[0]!.color).not.toBe(pair[1]!.color)
  })

  it('keeps every text of every bot clear of the others and on screen', () => {
    for (const [width, height] of SCREENS) {
      for (let n = 1; n <= 8; n++) {
        // every bot pitching, nobody pitching, and every other bot pitching
        for (const who of [() => true, () => false, (i: number) => i % 2 === 0]) {
          const slots = brokerSlots(fleet(n), { width, height }).map((s) => ({ key: s.degen.label, x: s.x, z: s.z }))
          const labels = botLabels(slots, new Set(slots.filter((_, i) => who(i)).map((s) => s.key)), { width, height })
          const rects = [...labels].flatMap(([key, l]) => [l.bubble && { key, kind: 'bubble', ...l.bubble }, l.tag && { key, kind: 'tag', ...l.tag }].filter((r) => !!r))
          expect(rects.length).toBeGreaterThanOrEqual(n)
          for (const a of rects) {
            const where = `${width}x${height}, ${n} bots, ${a.kind} of ${a.key}`
            expect(a.left, where).toBeGreaterThanOrEqual(-width / 2)
            expect(a.right, where).toBeLessThanOrEqual(width / 2)
            expect(a.top, where).toBeGreaterThanOrEqual(-height / 2 + 110) // below the header and its ticker
            expect(a.bottom, where).toBeLessThanOrEqual(height / 2)
            for (const b of rects) if (a !== b) expect(overlap(a, b), `${where} over ${b.kind} of ${b.key}`).toBe(false)
          }
        }
      }
    }
  })
})

describe('background crowd', () => {
  it('is stable and stays off the brokers and the posts', () => {
    const brokers = brokerSlots(fleet(8))
    const a = crowdSlots(60, brokers)
    expect(crowdSlots(60, brokers)).toEqual(a)
    expect(a.length).toBe(60)
    const standing = MODEL_POSTS.filter((_, i) => !STAGE_POSTS.includes(i))
    for (const c of a) {
      for (const b of brokers) expect(Math.hypot(c.x - b.x, c.z - b.z)).toBeGreaterThanOrEqual(1.6)
      for (const p of standing) expect(Math.hypot(c.x - p.x, c.z - p.z)).toBeGreaterThanOrEqual(3)
    }
  })

  it('stands whole in the picture: nobody so near the gallery that the screen edge cuts their legs', () => {
    for (const [w, h] of SCREENS) {
      const aspect = w / h
      const brokers = brokerSlots(fleet(6), { width: w, height: h })
      for (const c of [...crowdSlots(84, brokers, 7, isTall(aspect) ? 8 : 9), ...brokers]) {
        const feet = project(HOME_VIEW, aspect, [c.x, 0, c.z])
        // on screen across: then the feet are above the bottom edge
        if (Math.abs(feet.x) < aspect / 2) expect(feet.y, `${w}x${h} at ${c.x}, ${c.z}`).toBeLessThan(0.49)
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

  it('lifts neighbours to different levels and leaves distant bubbles low', () => {
    const levels = bubbleLevels([
      { key: 'a', x: 0, z: 1 },
      { key: 'b', x: 1, z: 2 },
      { key: 'c', x: 2, z: 0 },
      { key: 'far', x: 10, z: 0 },
    ])
    expect(levels.get('b')).toBe(0) // nearest the camera stays lowest
    expect(levels.get('far')).toBe(0)
    const near = ['a', 'b', 'c'].map((k) => levels.get(k))
    expect(new Set(near).size).toBe(3)
  })

  it('never gives two close bubbles the same level', () => {
    const pts = brokerSlots(fleet(8), { width: 1040, height: 800 }).map((s) => ({ key: s.degen.label, x: s.x, z: s.z }))
    const levels = bubbleLevels(pts)
    for (const a of pts) for (const b of pts) if (a !== b && Math.abs(a.x - b.x) < 3) expect(levels.get(a.key)).not.toBe(levels.get(b.key))
  })
})

describe('ticker tape', () => {
  it('lists the bots from the ranking and the called assets from the calls, nothing else', () => {
    const board = json<LeaderboardResponse>('leaderboard.get.response.example.json')
    const calls = json<CallsResponse>('calls.get.response.example.json').calls
    const items = tickerItems(board.ranking, calls)
    const symbols = items.map((i) => i.symbol)
    expect(symbols).toEqual([...board.ranking.map((r) => r.label.toUpperCase()), ...new Set(calls.filter((c) => c.receipts.chart.candles.length).map((c) => c.asset))])
    expect(tickerItems([], [])).toEqual([])
  })

  it('gives each page its own camera spot, and a bot page looks at that broker', () => {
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

  it('shortens display names for phone labels', () => {
    expect(shortName('Knife Catcher Kevin')).toBe('Kevin')
    expect(shortName('Demo Degen (Knife Catcher Kevin)')).toBe('Degen')
    expect(shortName('Solo')).toBe('Solo')
  })

  it('keeps a lane open in front of every broker', () => {
    const slots = brokerSlots(fleet(5))
    for (const c of crowdSlots(140, slots)) for (const b of slots) expect(Math.abs(c.x - b.x) < 1.1 && c.z > b.z - 0.4 && c.z < b.z + 6).toBe(false)
  })
})
