// Read-only views of names: through the Universal Resolver (what any ENS
// client sees) and straight from the registries (who owns what).
import { keccak256, toHex, type Address, type PublicClient } from 'viem'
import { normalize } from 'viem/ens'
import { ethRegistryAbi, sepoliaAddresses, userRegistryImplAbi } from './deployments/sepolia'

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
