// Layout of the 3D floor: stable spots, no collisions, bubbles that do not
// cover each other, and a ticker built only from the data it is given.
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import type { Call, CallsResponse, LeaderboardResponse } from '../lib/api-types'
import type { Degen } from '../lib/degens'
import { brokerSlots, bubbleLevels, cameraViewFor, crowdSlots, HOME_VIEW, shortName, latestOpenCallPerBot, POSTS, postSlot, tickerItems } from '../lib/floor'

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

describe('broker slots', () => {
  it('puts each broker at the post of its venue, in key order', () => {
    const slots = brokerSlots([degen('b', 5, 'binance'), degen('a', 2, 'derive'), degen('c', 9, 'derive')])
    expect(slots.map((s) => [s.degen.label, s.post])).toEqual([
      ['a', 'derive'],
      ['c', 'derive'],
      ['b', 'binance'],
    ])
    expect(slots[0]).toMatchObject(postSlot(POSTS.derive!, 0))
  })

  it('never puts two brokers on the same spot, up to a crowded floor', () => {
    const slots = brokerSlots(fleet(80))
    for (const a of slots) for (const b of slots) if (a !== b) expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeGreaterThan(0.7)
  })

  it('keeps existing brokers in place when a new one joins', () => {
    const before = brokerSlots(fleet(7))
    const after = brokerSlots([...fleet(7), degen('newcomer', 99, 'derive')])
    for (const s of before) expect(after.find((t) => t.degen.label === s.degen.label)).toMatchObject({ x: s.x, z: s.z })
  })
})

describe('background crowd', () => {
  it('is stable and stays off the brokers and the posts', () => {
    const brokers = brokerSlots(fleet(10))
    const a = crowdSlots(30, brokers)
    expect(crowdSlots(30, brokers)).toEqual(a)
    expect(a.length).toBe(30)
    for (const c of a) {
      for (const b of brokers) expect(Math.hypot(c.x - b.x, c.z - b.z)).toBeGreaterThanOrEqual(1.1)
      for (const p of Object.values(POSTS)) expect(Math.hypot(c.x - p.x, c.z - p.z)).toBeGreaterThanOrEqual(1.9)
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
    const pts = brokerSlots(fleet(40)).map((s) => ({ key: s.degen.label, x: s.x, z: s.z }))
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
    for (const c of crowdSlots(140, slots)) for (const b of slots) expect(Math.abs(c.x - b.x) < 0.95 && c.z > b.z && c.z < b.z + 4.5).toBe(false)
  })
})
