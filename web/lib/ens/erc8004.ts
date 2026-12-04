// Copied from ens/src/erc8004.ts by `npm run sync:ens` in web/. Edit the original, then sync.
// ERC-8004 IdentityRegistry on Sepolia: the bot key registers itself, so the
// agent NFT belongs to the bot address. The registration file is stored on
// chain as a base64 data: URI (eips.ethereum.org/EIPS/eip-8004, registration-v1).
import { parseEventLogs, type Address, type TransactionReceipt } from 'viem'
import { erc8004IdentityRegistryAbi, sepoliaAddresses } from './deployments/sepolia'
import { SEPOLIA_CHAIN_ID } from './encoding'

export const AGENT_REGISTRY = `eip155:${SEPOLIA_CHAIN_ID}:${sepoliaAddresses.erc8004IdentityRegistry}`

export type RegistrationInput = {
  ensName: string
  displayName: string
  description: string
  a2aUrl: string
  webUrl: string
  imageUrl?: string
  agentId?: bigint
}

/** ERC-8004 registration file for one bot. `registrations` is filled in once the id is known. */
export function registrationFile(p: RegistrationInput) {
  return {
    type: 'https://eips.ethereum.org/EIPS/eip-8004#registration-v1',
    name: p.displayName,
    description: p.description,
    ...(p.imageUrl ? { image: p.imageUrl } : {}),
    services: [
      { name: 'web', endpoint: p.webUrl },
      { name: 'A2A', endpoint: `${p.a2aUrl.replace(/\/$/, '')}/.well-known/agent-card.json`, version: '1.0' },
      { name: 'ENS', endpoint: p.ensName, version: 'v1' },
    ],
    x402Support: false,
    active: true,
    registrations: p.agentId === undefined ? [] : [{ agentId: Number(p.agentId), agentRegistry: AGENT_REGISTRY }],
    supportedTrust: [],
  }
}

// Base64 of UTF-8 without Buffer, so this module also runs in the browser.
const toBase64 = (text: string) => btoa(Array.from(new TextEncoder().encode(text), (b) => String.fromCharCode(b)).join(''))
const fromBase64 = (b64: string) => new TextDecoder().decode(Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)))

export const toDataUri = (file: object) => `data:application/json;base64,${toBase64(JSON.stringify(file))}`

export function fromDataUri(uri: string): unknown {
  const prefix = 'data:application/json;base64,'
  if (!uri.startsWith(prefix)) return undefined
  try {
    return JSON.parse(fromBase64(uri.slice(prefix.length)))
  } catch {
    return undefined
  }
}

/** The agentId from the Registered event of a register() receipt, for this owner. */
export function agentIdFromReceipt(receipt: TransactionReceipt, owner: Address): bigint {
  const logs = parseEventLogs({ abi: erc8004IdentityRegistryAbi, eventName: 'Registered', logs: receipt.logs })
  const mine = logs.find((l) => l.args.owner.toLowerCase() === owner.toLowerCase())
  if (!mine) throw new Error(`no Registered event for ${owner} in ${receipt.transactionHash}`)
  return mine.args.agentId
}

export const identityRegistry = { address: sepoliaAddresses.erc8004IdentityRegistry, abi: erc8004IdentityRegistryAbi } as const
