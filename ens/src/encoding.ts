// Byte formats of the ENS records DegenBot writes:
// ERC-7930 interoperable addresses (ENSIP-25, ENSIP-31), ENSIP-28 owned
// accounts with EIP-712 consent, and DNS-encoded names.
import {
  concat,
  encodeAbiParameters,
  getAddress,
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

/** DNS wire-format name, as the ENSv2 registries and setAlias expect. */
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
