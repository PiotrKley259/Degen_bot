// Copied from ens/src/roles.ts by `npm run sync:ens` in web/. Edit the original, then sync.
// Role bits of the official ENSv2 contracts on Sepolia, copied from
// contracts-v2 @ 5026725 (PermissionedResolverLib.sol, RegistryRolesLib.sol).
//
// Resolver rights are granted per argument, not per name: ROLE_SET_TEXT on
// resource keccak256(key) lets an account write that text key on every name
// the resolver serves. Each bot therefore gets its own resolver, which makes
// "this key on this resolver" mean "this key on this bot".
import { encodePacked, keccak256, toHex } from 'viem'

/** One unit in each of the 64 role slots (32 regular + 32 admin). */
export const ALL_ROLES = 0x1111111111111111111111111111111111111111111111111111111111111111n
export const ADMIN = (role: bigint) => role << 128n
export const ROOT_RESOURCE = 0n

export const ResolverRoles = {
  SET_ADDRESS: 1n << 0n,
  SET_TEXT: 1n << 4n,
  SET_CONTENTHASH: 1n << 8n,
  SET_ABI: 1n << 12n,
  SET_INTERFACE: 1n << 16n,
  SET_NAME: 1n << 20n,
  SET_DATA: 1n << 24n,
  LINK: 1n << 28n,
  CAN_NAME: 1n << 120n,
  UPGRADE: 1n << 124n,
} as const

export const RegistryRoles = {
  REGISTRAR: 1n << 0n,
  REGISTER_RESERVED: 1n << 4n,
  SET_PARENT: 1n << 8n,
  UNREGISTER: 1n << 12n,
  RENEW: 1n << 16n,
  SET_SUBREGISTRY: 1n << 20n,
  SET_RESOLVER: 1n << 24n,
  CAN_TRANSFER: 1n << 28n,
  SET_URI: 1n << 36n,
  CAN_NAME: 1n << 120n,
  UPGRADE: 1n << 124n,
} as const

/** Resolver EAC resource of a text or data key: keccak256(bytes(key)). */
export const keyResource = (key: string): bigint => BigInt(keccak256(toHex(key)))

/** Resolver EAC resource of an address coin type: keccak256(abi.encodePacked(uint256)). */
export const coinTypeResource = (coinType: bigint): bigint => BigInt(keccak256(encodePacked(['uint256'], [coinType])))
