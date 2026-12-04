// Copied from ens/src/read.ts by `npm run sync:ens` in web/. Edit the original, then sync.
// Read-only views of names: through the Universal Resolver (what any ENS
// client sees) and straight from the registries (who owns what).
import {
  BaseError,
  ContractFunctionRevertedError,
  decodeAbiParameters,
  decodeFunctionResult,
  encodeFunctionData,
  getAddress,
  keccak256,
  namehash,
  size,
  toHex,
  zeroAddress,
  type Address,
  type Hex,
  type PublicClient,
} from 'viem'
import { normalize } from 'viem/ens'
import { ethRegistryAbi, sepoliaAddresses, universalResolverV2Abi, userRegistryImplAbi } from './deployments/sepolia'
import { dnsEncode } from './encoding'
import { ETH_COIN_TYPE, profileAbi } from './resolver'

export const labelId = (label: string) => BigInt(keccak256(toHex(label)))

const STATUS = ['AVAILABLE', 'RESERVED', 'REGISTERED'] as const

export type RegistryEntry = {
  registry: Address
  label: string
  status: string
  owner: Address
  expiry: bigint
  resolver: Address
  subregistry: Address
}

export async function readEntry(client: PublicClient, registry: Address, label: string): Promise<RegistryEntry> {
  const abi = registry.toLowerCase() === sepoliaAddresses.ethRegistry.toLowerCase() ? ethRegistryAbi : userRegistryImplAbi
  const [state, resolver, subregistry] = await Promise.all([
    client.readContract({ address: registry, abi, functionName: 'getState', args: [labelId(label)] }),
    client.readContract({ address: registry, abi, functionName: 'getResolver', args: [label] }),
    client.readContract({ address: registry, abi, functionName: 'getSubregistry', args: [label] }),
  ])
  return {
    registry,
    label,
    status: STATUS[state.status] ?? `UNKNOWN(${state.status})`,
    owner: state.latestOwner,
    expiry: state.expiry,
    resolver,
    subregistry,
  }
}

/** Address and text records as any ENS client resolves them (Universal Resolver). */
export async function resolveName(client: PublicClient, name: string, keys: string[]) {
  const n = normalize(name)
  const [address, ...texts] = await Promise.all([
    client.getEnsAddress({ name: n }).catch(() => null),
    ...keys.map((key) => client.getEnsText({ name: n, key }).catch(() => null)),
  ])
  return { name: n, address, texts: Object.fromEntries(keys.map((k, i) => [k, texts[i] ?? null])) }
}

const multicallAbi = [
  { type: 'function', name: 'multicall', stateMutability: 'nonpayable', inputs: [{ name: 'data', type: 'bytes[]' }], outputs: [{ type: 'bytes[]' }] },
] as const

export type NameRecords = {
  name: string
  /** Resolver the Universal Resolver found for the name; zero address when the name does not resolve. */
  resolver: Address
  address: Address | null
  texts: Record<string, string>
  data: Record<string, Hex>
}

/**
 * Address, text and data records of one name in a single eth_call through the
 * Universal Resolver (resolve(name, multicall(...))), as any ENS client sees them.
 * Empty values are left out of `texts` and `data`.
 */
export async function readName(client: PublicClient, name: string, textKeys: readonly string[], dataKeys: readonly string[] = []): Promise<NameRecords> {
  const node = namehash(name)
  const calls: Hex[] = [
    encodeFunctionData({ abi: profileAbi, functionName: 'addr', args: [node, ETH_COIN_TYPE] }),
    ...textKeys.map((key) => encodeFunctionData({ abi: profileAbi, functionName: 'text', args: [node, key] })),
    ...dataKeys.map((key) => encodeFunctionData({ abi: profileAbi, functionName: 'data', args: [node, key] })),
  ]
  const empty: NameRecords = { name, resolver: zeroAddress, address: null, texts: {}, data: {} }
  let res: Hex
  let resolver: Address
  try {
    ;[res, resolver] = await client.readContract({
      address: sepoliaAddresses.universalResolver,
      abi: universalResolverV2Abi,
      functionName: 'resolve',
      args: [dnsEncode(name), encodeFunctionData({ abi: multicallAbi, functionName: 'multicall', args: [calls] })],
    })
  } catch (err) {
    // ResolverNotFound / ResolverNotContract: the name does not resolve.
    if (err instanceof BaseError && err.walk((e) => e instanceof ContractFunctionRevertedError)) return empty
    throw err
  }
  const [parts] = decodeAbiParameters([{ type: 'bytes[]' }], res)
  const out: NameRecords = { ...empty, resolver }
  const safe = <T>(f: () => T): T | undefined => {
    try {
      return f()
    } catch {
      return undefined
    }
  }
  const addrBytes = safe(() => decodeFunctionResult({ abi: profileAbi, functionName: 'addr', args: [node, ETH_COIN_TYPE], data: parts[0]! }))
  if (addrBytes && size(addrBytes) === 20) out.address = getAddress(addrBytes)
  textKeys.forEach((key, i) => {
    const v = safe(() => decodeFunctionResult({ abi: profileAbi, functionName: 'text', data: parts[1 + i]! }))
    if (v) out.texts[key] = v
  })
  dataKeys.forEach((key, i) => {
    const v = safe(() => decodeFunctionResult({ abi: profileAbi, functionName: 'data', data: parts[1 + textKeys.length + i]! }))
    if (v && v !== '0x') out.data[key] = v.toLowerCase() as Hex
  })
  return out
}
