// Copied from ens/src/resolver.ts by `npm run sync:ens` in web/. Edit the original, then sync.
// Calls on the official ENSv2 PermissionedResolver (contracts-v2 @ 5026725).
//
// Setters take the DNS-encoded name: setText(bytes name, string key, string value).
// Reads go through resolve(bytes name, bytes data) with a classic resolver
// call inside, which is what the Universal Resolver does too.
import {
  bytesToHex,
  decodeFunctionResult,
  encodeFunctionData,
  getAddress,
  hexToBytes,
  namehash,
  parseAbi,
  type Address,
  type Hex,
  type PublicClient,
} from 'viem'
import { permissionedResolverImplAbi } from './deployments/sepolia'
import { dnsEncode } from './encoding'
import { keyResource, ResolverRoles } from './roles'

export const ETH_COIN_TYPE = 60n

/** Classic resolver getters, wrapped inside resolve(name, data). */
export const profileAbi = parseAbi([
  'function addr(bytes32 node) view returns (address)',
  'function addr(bytes32 node, uint256 coinType) view returns (bytes)',
  'function text(bytes32 node, string key) view returns (string)',
  'function data(bytes32 node, string key) view returns (bytes)',
])

const enc = (functionName: 'setText' | 'setData' | 'setAddress', args: readonly unknown[]): Hex =>
  encodeFunctionData({ abi: permissionedResolverImplAbi, functionName, args } as never)

export const setTextCall = (name: string, key: string, value: string): Hex => enc('setText', [dnsEncode(name), key, value])
export const setDataCall = (name: string, key: string, value: Hex): Hex => enc('setData', [dnsEncode(name), key, value])
export const setEthAddressCall = (name: string, address: Address): Hex =>
  enc('setAddress', [dnsEncode(name), ETH_COIN_TYPE, getAddress(address)])

/** grantSetterRoles(setter, account): the right to call that setter with that key, on any name of this resolver. */
export const grantTextKeyCall = (key: string, account: Address): Hex =>
  encodeFunctionData({ abi: permissionedResolverImplAbi, functionName: 'grantSetterRoles', args: [setTextCall('', key, ''), account] })

export const revokeTextKeyCall = (key: string, account: Address): Hex =>
  encodeFunctionData({ abi: permissionedResolverImplAbi, functionName: 'revokeRoles', args: [keyResource(key), ResolverRoles.SET_TEXT, account] })

export const linkToNodeCall = (sourceName: string, targetName: string): Hex =>
  encodeFunctionData({ abi: permissionedResolverImplAbi, functionName: 'linkToNode', args: [dnsEncode(sourceName), namehash(targetName)] })

export const multicallCall = (resolver: Address, calls: Hex[]) =>
  ({ address: resolver, abi: permissionedResolverImplAbi, functionName: 'multicall', args: [calls] }) as const

async function resolveRaw(client: PublicClient, resolver: Address, name: string, data: Hex): Promise<Hex> {
  return client.readContract({ address: resolver, abi: permissionedResolverImplAbi, functionName: 'resolve', args: [dnsEncode(name), data] })
}

/** Text record read straight from one resolver. */
export async function readText(client: PublicClient, resolver: Address, name: string, key: string): Promise<string> {
  const data = encodeFunctionData({ abi: profileAbi, functionName: 'text', args: [namehash(name), key] })
  return decodeFunctionResult({ abi: profileAbi, functionName: 'text', data: await resolveRaw(client, resolver, name, data) })
}

/** Data record (ENSIP-24) read straight from one resolver; 0x when empty. */
export async function readData(client: PublicClient, resolver: Address, name: string, key: string): Promise<Hex> {
  const data = encodeFunctionData({ abi: profileAbi, functionName: 'data', args: [namehash(name), key] })
  return decodeFunctionResult({ abi: profileAbi, functionName: 'data', data: await resolveRaw(client, resolver, name, data) })
}

/** ETH address record read straight from one resolver; undefined when empty. */
export async function readEthAddress(client: PublicClient, resolver: Address, name: string): Promise<Address | undefined> {
  const data = encodeFunctionData({ abi: profileAbi, functionName: 'addr', args: [namehash(name), ETH_COIN_TYPE] })
  const raw = decodeFunctionResult({ abi: profileAbi, functionName: 'addr', args: [namehash(name), ETH_COIN_TYPE], data: await resolveRaw(client, resolver, name, data) })
  const bytes = hexToBytes(raw)
  return bytes.length === 20 ? getAddress(bytesToHex(bytes)) : undefined
}

/** Whether `account` may write text `key` on this resolver (per-key grant or root). */
export function canWriteText(client: PublicClient, resolver: Address, key: string, account: Address): Promise<boolean> {
  return client.readContract({
    address: resolver,
    abi: permissionedResolverImplAbi,
    functionName: 'hasRoles',
    args: [keyResource(key), ResolverRoles.SET_TEXT, account],
  })
}
