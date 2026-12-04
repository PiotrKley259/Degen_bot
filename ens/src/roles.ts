// Role bits of the ENSv2 contracts deployed on Sepolia, copied from the
// deployed sources (PermissionedResolverLib.sol, RegistryRolesLib.sol).
// They differ from docs.ens.domains, which describes a newer version:
// for example ROLE_SET_DATA is 1 << 36 here and 1 << 28 is ROLE_SET_ALIAS.
import { encodeAbiParameters, keccak256, toHex, type Hex } from 'viem'

/** One unit in each of the 64 role slots (32 regular + 32 admin). */
export const ALL_ROLES = 0x1111111111111111111111111111111111111111111111111111111111111111n
export const ADMIN = (role: bigint) => role << 128n

export const ResolverRoles = {
  SET_ADDR: 1n << 0n,
  SET_TEXT: 1n << 4n,
  SET_CONTENTHASH: 1n << 8n,
  SET_PUBKEY: 1n << 12n,
  SET_ABI: 1n << 16n,
  SET_INTERFACE: 1n << 20n,
  SET_NAME: 1n << 24n,
  SET_ALIAS: 1n << 28n,
  CLEAR: 1n << 32n,
  SET_DATA: 1n << 36n,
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
  CAN_TRANSFER_ADMIN: (1n << 28n) << 128n,
  SET_URI: 1n << 36n,
  CAN_NAME: 1n << 120n,
  UPGRADE: 1n << 124n,
} as const

const ZERO32: Hex = `0x${'00'.repeat(32)}`

/** Resolver EAC resource for (node, part); 0 for (any name, any part). */
export function resolverResource(node: Hex, part: Hex): bigint {
  if (node === ZERO32 && part === ZERO32) return 0n
  return BigInt(keccak256(encodeAbiParameters([{ type: 'bytes32' }, { type: 'bytes32' }], [node, part])))
}

/** Part hash of a text or data key. */
export const keyPart = (key: string): Hex => keccak256(toHex(key))
