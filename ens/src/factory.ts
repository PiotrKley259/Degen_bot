// Deterministic proxies from the ENSv2 VerifiableFactory: per-account
// PermissionedResolvers and per-name UserRegistries.
import {
  encodeAbiParameters,
  encodeFunctionData,
  keccak256,
  namehash,
  stringToHex,
  type Address,
  type Hex,
  type PublicClient,
} from 'viem'
import { permissionedResolverImplAbi, sepoliaAddresses, userRegistryImplAbi, verifiableFactoryAbi } from './deployments/sepolia'

/** A root-resource grant passed to initialize(). */
export type Grant = { account: Address; roleBitmap: bigint }

/** Salt scheme from the ENSv2 docs: keccak256("OwnedResolver", owner, version). */
export const ownedResolverSalt = (owner: Address, version = 0n): bigint =>
  BigInt(
    keccak256(
      encodeAbiParameters(
        [{ type: 'bytes32' }, { type: 'address' }, { type: 'uint256' }],
        [keccak256(stringToHex('OwnedResolver')), owner, version],
      ),
    ),
  )

/** Salt scheme from the ENSv2 docs: keccak256("UserRegistry", namehash, version). */
export const userRegistrySalt = (name: string, version = 0n): bigint =>
  BigInt(
    keccak256(
      encodeAbiParameters(
        [{ type: 'bytes32' }, { type: 'bytes32' }, { type: 'uint256' }],
        [keccak256(stringToHex('UserRegistry')), namehash(name), version],
      ),
    ),
  )

/** Address deployProxy(…, salt, …) will use when sent by `deployer`, from the factory itself. */
export function predictProxy(client: PublicClient, deployer: Address, salt: bigint): Promise<Address> {
  return client.readContract({
    address: sepoliaAddresses.verifiableFactory,
    abi: verifiableFactoryAbi,
    functionName: 'predictProxyAddress',
    args: [deployer, salt],
  })
}

export async function hasCode(client: PublicClient, address: Address): Promise<boolean> {
  const code = await client.getCode({ address })
  return code !== undefined && code !== '0x'
}

/**
 * deployProxy call for a PermissionedResolver. `grants` are root roles;
 * `calls` (setters) run inside initialize without role checks, so every
 * record of a new name can be written in the deploy transaction.
 */
export const resolverDeployCall = (salt: bigint, grants: Grant[], calls: Hex[]) =>
  ({
    address: sepoliaAddresses.verifiableFactory,
    abi: verifiableFactoryAbi,
    functionName: 'deployProxy',
    args: [
      sepoliaAddresses.permissionedResolverImpl,
      salt,
      encodeFunctionData({ abi: permissionedResolverImplAbi, functionName: 'initialize', args: [grants, calls] }),
    ],
  }) as const

/** deployProxy call for a UserRegistry whose root roles go to `grants`. */
export const userRegistryDeployCall = (salt: bigint, grants: Grant[]) =>
  ({
    address: sepoliaAddresses.verifiableFactory,
    abi: verifiableFactoryAbi,
    functionName: 'deployProxy',
    args: [
      sepoliaAddresses.userRegistryImpl,
      salt,
      encodeFunctionData({ abi: userRegistryImplAbi, functionName: 'initialize', args: [grants] }),
    ],
  }) as const
