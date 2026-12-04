// Copied from ens/src/records.ts by `npm run sync:ens` in web/. Edit the original, then sync.
// The record set of a bot name (shared/ens-records.md): which keys exist,
// how each value is built at spawn, and which keys the bot key may write.
import { type Address, type Hex } from 'viem'
import { sepoliaAddresses } from './deployments/sepolia'
import {
  accountProofKey,
  accountsKey,
  agentRegistrationKey,
  encodeAccountProof,
  encodeAccounts,
  erc7930,
  paymentPreference,
  SEPOLIA_CHAIN_ID,
} from './encoding'

/** Records the bot's own key may write (granted per key on its resolver). */
export const WRITABLE_KEYS = ['degen-status', 'degen-stats', 'degen-idea', 'degen-inbox'] as const
export type WritableKey = (typeof WRITABLE_KEYS)[number]

/** Text records every bot name carries, besides the ENSIP-25 key that depends on the agent id. */
export const TEXT_KEYS = [
  'agent-context',
  'agent-endpoint[a2a]',
  'agent-endpoint[web]',
  'degen-persona',
  'degen-venue',
  'degen-index',
  'degen-owner',
  'degen-agent-id',
  ...WRITABLE_KEYS,
] as const

/** Names under the project that are not bots. */
export const RESERVED_LABELS = new Set(['canary', 'graveyard'])

export const FLEET_INDEX_KEY = 'degen-fleet'
export const GRAVEYARD_INDEX_KEY = 'degen-graveyard'

/** Chain where the bot's trading account lives: Derive testnet settles on Sepolia. */
export const ACCOUNTS_CHAIN_ID = SEPOLIA_CHAIN_ID
export const CONSENT_LIFETIME_S = 365n * 24n * 60n * 60n

export const agentRegistrationRecordKey = (agentId: string | bigint) =>
  agentRegistrationKey(SEPOLIA_CHAIN_ID, sepoliaAddresses.erc8004IdentityRegistry, agentId)

/** ENSIP-31 tips: native Sepolia ETH first, then the ENS MockUSDC on Sepolia. */
export const PAYMENT_PREFERENCE: Hex = paymentPreference([
  erc7930(SEPOLIA_CHAIN_ID),
  erc7930(SEPOLIA_CHAIN_ID, sepoliaAddresses.mockUsdc),
])

export type SpawnRecordInput = {
  label: string
  displayName: string
  persona: string
  venue: string
  index: number
  owner: Address | null
  parent: string | null
  gen: number
  context: string
  a2aUrl: string
  webUrl: string
}

/** Text records written at spawn, before the agent id is known. */
export function spawnTexts(p: SpawnRecordInput): Record<string, string> {
  return {
    'agent-context': p.context,
    'agent-endpoint[a2a]': p.a2aUrl,
    'agent-endpoint[web]': `${p.webUrl.replace(/\/$/, '')}/bot/${p.label}`,
    'degen-persona': JSON.stringify({ key: p.persona, name: p.displayName, gen: p.gen, parent: p.parent }),
    'degen-venue': p.venue,
    'degen-index': String(p.index),
    'degen-owner': p.owner ?? '',
    'degen-status': 'alive',
  }
}

/** Text records that need the ERC-8004 agent id (ENSIP-25 link and its lookup key). */
export function agentTexts(agentId: bigint): Record<string, string> {
  return { [agentRegistrationRecordKey(agentId)]: '1', 'degen-agent-id': agentId.toString() }
}

/** ENSIP-28 and ENSIP-31 data records. */
export function spawnData(bot: Address, expiresAt: bigint, consentSignature: Hex): Record<string, Hex> {
  return {
    [accountsKey(ACCOUNTS_CHAIN_ID)]: encodeAccounts([bot]),
    [accountProofKey(ACCOUNTS_CHAIN_ID, bot)]: encodeAccountProof(expiresAt, consentSignature),
    'payment-preference': PAYMENT_PREFERENCE,
  }
}

/** Data keys to read back for a bot address. */
export const dataKeys = (bot: Address) => [accountsKey(ACCOUNTS_CHAIN_ID), accountProofKey(ACCOUNTS_CHAIN_ID, bot), 'payment-preference']

/** Parse a JSON array of labels from an index record; tolerant of empty or broken values. */
export function parseLabels(value: string | null | undefined): string[] {
  if (!value) return []
  try {
    const v: unknown = JSON.parse(value)
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []
  } catch {
    return []
  }
}
