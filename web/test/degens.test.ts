// The web app joins ENS (who exists) with the backend (numbers). Records are
// written by bots and other programs, so every parser must survive bad input.
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import type { BotsResponse } from '../lib/api-types'
import { parseInbox, parsePersona, parseStats, toDegen } from '../lib/degens'
import type { EnsBot } from '../lib/fleet'

const backend = JSON.parse(readFileSync(new URL('../../shared/api/bots.get.response.example.json', import.meta.url), 'utf8')) as BotsResponse
const ensExample = JSON.parse(readFileSync(new URL('../../shared/ens/bots.get.response.example.json', import.meta.url), 'utf8')) as { bots: EnsBot[] }

describe('joining ENS and backend data', () => {
  it('takes identity from ENS and numbers from the backend by label', () => {
    const ens = ensExample.bots.find((b) => b.status === 'alive')!
    const d = toDegen(ens, backend.bots)
    expect(d.name).toBe(ens.name)
    // the stage name with its joke stays in the persona; the name shown is the plain one, as ENS spells it
    expect(d.persona.name).toBe(JSON.parse(ens.records['degen-persona']!).name)
    expect(d.displayName.toLowerCase().replace(/[^a-z0-9]/g, '')).toBe(ens.label.replace(/[^a-z0-9]/g, ''))
    expect(d.live?.label).toBe(backend.bots.find((b) => b.label === ens.label)?.label)
  })

  it('never attaches live numbers to a dead bot', () => {
    const dead = ensExample.bots.find((b) => b.status === 'dead')
    if (!dead) return
    expect(toDegen(dead, backend.bots).live).toBeUndefined()
  })

  it('keeps working without the backend', () => {
    expect(toDegen(ensExample.bots[0]!, undefined).live).toBeUndefined()
  })
})

describe('record parsers', () => {
  it('degen-persona', () => {
    expect(parsePersona('{"key":"train","name":"Chad","gen":2,"parent":"chad"}', 'chad-2')).toEqual({ key: 'train', name: 'Chad', gen: 2, parent: 'chad' })
    expect(parsePersona('not json', 'x')).toEqual({ key: 'unknown', name: 'x', gen: 1, parent: null })
    expect(parsePersona(undefined, 'x').name).toBe('x')
  })

  it('degen-inbox', () => {
    expect(parseInbox('[{"from":"tina","text":"nice top","t":1}]')).toEqual([{ from: 'tina', text: 'nice top', t: 1 }])
    expect(parseInbox('[{"from":"tina"},null,3]')).toEqual([])
    expect(parseInbox('gm')).toEqual([{ from: '', text: 'gm', t: null }])
    expect(parseInbox('')).toEqual([])
  })

  it('degen-stats', () => {
    expect(parseStats('{"score":1.5,"ret":3.2,"mdd":2.1,"trades":4,"t":9}')).toEqual({ score: 1.5, ret: 3.2, mdd: 2.1, trades: 4, t: 9 })
    expect(parseStats('{"score":"high"}')).toEqual({ score: null, ret: null, mdd: null, trades: null, t: null })
    expect(parseStats('{')).toBeNull()
  })
})
