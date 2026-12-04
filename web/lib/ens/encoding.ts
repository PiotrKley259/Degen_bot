// Copied from ens/src/encoding.ts by `npm run sync:ens` in web/. Edit the original, then sync.
// Byte formats of the ENS records DegenBot writes:
// ERC-7930 interoperable addresses (ENSIP-25, ENSIP-31), ENSIP-28 owned
// accounts with EIP-712 consent, and DNS-encoded names.
import {
  bytesToHex,
  concat,
  decodeAbiParameters,
  encodeAbiParameters,
  getAddress,
  hexToBytes,
  namehash,
  numberToHex,
  pad,
  size,
  toHex,
  type Address,
  type Hex,
} from 'viem'
import { packetToBytes } from 'viem/ens'

export const SEPOLIA_CHAIN_ID = 11155111

/** DNS wire-format name, as the ENSv2 resolver setters and linkToNode expect. */
export const dnsEncode = (name: string): Hex => toHex(packetToBytes(name))

/** Minimal big-endian bytes of an EVM chain id. */
function chainReference(chainId: number | bigint): Hex {
  const hex = numberToHex(chainId)
  return (hex.length % 2 ? `0x0${hex.slice(2)}` : hex) as Hex
}

/**
 * ERC-7930 v1 interoperable address for an EVM chain:
 * version 0x0001 | chain type 0x0000 (eip155) | ref length | chain ref | addr length | addr.
 * With no address it is a chain identifier (the chain's native asset in ENSIP-31).
 */
export function erc7930(chainId: number | bigint, address?: Address): Hex {
  const ref = chainReference(chainId)
  const parts: Hex[] = ['0x0001', '0x0000', numberToHex(size(ref), { size: 1 }), ref]
  if (address) parts.push('0x14', getAddress(address).toLowerCase() as Hex)
  else parts.push('0x00')
  return concat(parts)
}

/** ENSIP-25 text record key linking a name to an agent registry entry. */
export const agentRegistrationKey = (chainId: number, registry: Address, agentId: string | bigint) =>
  `agent-registration[${erc7930(chainId, registry)}][${agentId}]`

/** ENSIP-31 payment-preference value: entries concatenated, earlier = preferred chain. */
export const paymentPreference = (entries: Hex[]): Hex => concat(entries)

// ENSIP-28: owned accounts

export const accountsKey = (chainId: number) => `accounts[${chainId}]`
export const accountProofKey = (chainId: number, account: Address) =>
  `accounts[${chainId}][${account.toLowerCase()}]`

/** abi.encode(address, address, ...): one 32-byte word per account. */
export const encodeAccounts = (accounts: Address[]): Hex =>
  concat(accounts.map((a) => pad(getAddress(a).toLowerCase() as Hex, { size: 32 })))

/** abi.encode(uint256 expiresAt, bytes signature). */
export const encodeAccountProof = (expiresAt: bigint, signature: Hex): Hex =>
  encodeAbiParameters([{ type: 'uint256' }, { type: 'bytes' }], [expiresAt, signature])

export const CONSENT_TYPES = {
  Consent: [
    { name: 'node', type: 'bytes32' },
    { name: 'accountChainId', type: 'uint256' },
    { name: 'account', type: 'address' },
    { name: 'expiresAt', type: 'uint256' },
  ],
} as const

/** EIP-712 typed data the listed account signs to consent to being listed under `name`. */
export function consentTypedData(p: {
  name: string
  recordsChainId: number
  accountChainId: number
  account: Address
  expiresAt: bigint
}) {
  return {
    domain: { name: 'ENS Name Owned Accounts', version: '1', chainId: p.recordsChainId },
    types: CONSENT_TYPES,
    primaryType: 'Consent' as const,
    message: {
      node: namehash(p.name),
      accountChainId: BigInt(p.accountChainId),
      account: getAddress(p.account),
      expiresAt: p.expiresAt,
    },
  }
}

export type Erc7930 = { chainType: number; chainId: bigint; address: Address | null }

/** Split concatenated ERC-7930 v1 entries (ENSIP-31). Throws on malformed input. */
export function parseErc7930List(value: Hex): Erc7930[] {
  const b = hexToBytes(value)
  const out: Erc7930[] = []
  let i = 0
  const need = (n: number) => {
    if (i + n > b.length) throw new Error(`ERC-7930: truncated at byte ${i}`)
  }
  while (i < b.length) {
    need(5)
    const version = (b[i]! << 8) | b[i + 1]!
    if (version !== 1) throw new Error(`ERC-7930: version ${version} at byte ${i}`)
    const chainType = (b[i + 2]! << 8) | b[i + 3]!
    const refLen = b[i + 4]!
    i += 5
    need(refLen + 1)
    const chainId = refLen ? BigInt(bytesToHex(b.slice(i, i + refLen))) : 0n
    i += refLen
    const addrLen = b[i]!
    i += 1
    need(addrLen)
    if (addrLen !== 0 && addrLen !== 20) throw new Error(`ERC-7930: address length ${addrLen}`)
    const address = addrLen ? getAddress(bytesToHex(b.slice(i, i + addrLen))) : null
    i += addrLen
    out.push({ chainType, chainId, address })
  }
  return out
}

/** Inverse of encodeAccounts: one address per 32-byte word. */
export function decodeAccounts(value: Hex): Address[] {
  const b = hexToBytes(value)
  if (b.length % 32) throw new Error('accounts record is not a list of 32-byte words')
  const out: Address[] = []
  for (let i = 0; i < b.length; i += 32) out.push(getAddress(bytesToHex(b.slice(i + 12, i + 32))))
  return out
}

/** Inverse of encodeAccountProof. */
export function decodeAccountProof(value: Hex): { expiresAt: bigint; signature: Hex } {
  const [expiresAt, signature] = decodeAbiParameters([{ type: 'uint256' }, { type: 'bytes' }], value)
  return { expiresAt, signature }
}
