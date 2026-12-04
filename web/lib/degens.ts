// One degen = its ENS name (the list and identity) joined with the backend's
// live numbers by label. ENS decides who exists; the backend only adds numbers.
import type { Bot } from './api-types'
import type { EnsBot } from './fleet'

export type PersonaKey = Bot['persona']
export type Venue = Bot['venue']

export type PersonaRecord = { key: PersonaKey | string; name: string; gen: number; parent: string | null }

export type Degen = {
  label: string
  name: string
  /** The plain name shown everywhere (plainName); the stage name with the joke stays in persona.name. */
  displayName: string
  persona: PersonaRecord
  venue: string
  status: 'alive' | 'dead'
  owner: string | null
  ens: EnsBot
  live: Bot | undefined
}

export function parsePersona(value: string | undefined, label: string): PersonaRecord {
  try {
    const p = JSON.parse(value ?? '') as Partial<PersonaRecord>
    if (p && typeof p.key === 'string') return { key: p.key, name: p.name || label, gen: Number(p.gen ?? 1), parent: p.parent ?? null }
  } catch {
    // fall through
  }
  return { key: 'unknown', name: label, gen: 1, parent: null }
}

/**
 * The plain name of a bot, without the joke: "Choo-Choo Chad" (chad) is Chad, "Maboy
 * (Double-or-Nothing Dave)" (maboy) is Maboy. It is the end of the stage name that spells the
 * bot's ENS label, so the name on screen is the name in ENS; a stage name that does not end
 * with the label gives the label itself, with capitals. An adopted bot (`owned`) whose owner
 * gave it a name of its own keeps that name: "Captain Hook" (hook7) is Captain Hook.
 */
export function plainName(stageName: string, label: string, owned = false): string {
  const letters = (t: string) => t.toLowerCase().replace(/[^a-z0-9]/g, '')
  const own = stageName.replace(/\s*\(.*\)\s*$/, '').trim()
  const words = own.split(/\s+/).filter(Boolean)
  for (let from = words.length - 1; from >= 0; from--) {
    const tail = words.slice(from).join(' ')
    if (letters(tail) === letters(label)) return tail
  }
  // a name its owner chose is not a house joke: it is shown as given
  if (owned && own) return own
  return label.split(/[-_]+/).filter(Boolean).map((w) => w[0]!.toUpperCase() + w.slice(1)).join(' ') || label
}

export function toDegen(ens: EnsBot, backend: Bot[] | undefined): Degen {
  const persona = parsePersona(ens.records['degen-persona'], ens.label)
  const live = ens.status === 'alive' ? backend?.find((b) => b.label === ens.label) : undefined
  return {
    label: ens.label,
    name: ens.name,
    displayName: plainName(persona.name, ens.label, !!ens.records['degen-owner']),
    persona,
    venue: ens.records['degen-venue'] ?? '',
    status: ens.status,
    owner: ens.records['degen-owner'] || null,
    ens,
    live,
  }
}

/** Notes in degen-inbox: a JSON array of {from, text, t}; tolerant of anything else. */
export type InboxNote = { from: string; text: string; t: number | null }
export function parseInbox(value: string | undefined): InboxNote[] {
  if (!value) return []
  try {
    const v: unknown = JSON.parse(value)
    if (!Array.isArray(v)) return []
    return v
      .filter((n): n is Record<string, unknown> => !!n && typeof n === 'object')
      .map((n) => ({ from: String(n.from ?? ''), text: String(n.text ?? ''), t: typeof n.t === 'number' ? n.t : null }))
      .filter((n) => n.text)
  } catch {
    return [{ from: '', text: value, t: null }]
  }
}

/** degen-stats as the bot last wrote it on chain: {score, ret, mdd, trades, t}. */
export type ChainStats = { score: number | null; ret: number | null; mdd: number | null; trades: number | null; t: number | null }
export function parseStats(value: string | undefined): ChainStats | null {
  if (!value) return null
  try {
    const v = JSON.parse(value) as Record<string, unknown>
    const num = (x: unknown) => (typeof x === 'number' && Number.isFinite(x) ? x : null)
    return { score: num(v.score), ret: num(v.ret), mdd: num(v.mdd), trades: num(v.trades), t: num(v.t) }
  } catch {
    return null
  }
}
