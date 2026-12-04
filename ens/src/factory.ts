// Deterministic proxies from the ENSv2 VerifiableFactory: per-account
// PermissionedResolvers and per-name UserRegistries.
import {
  concat,
  encodeAbiParameters,
  encodeFunctionData,
  getCreate2Address,
  keccak256,
  namehash,
  stringToHex,
  type Address,
  type Hex,
  type PublicClient,
} from 'viem'
import { permissionedResolverImplAbi, sepoliaAddresses, userRegistryImplAbi, verifiableFactoryAbi } from './deployments/sepolia'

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

/** CREATE2 address of a factory proxy (EIP-1167 + appended outer salt). */
export function predictProxyAddress(p: { proxyLogic: Address; deployer: Address; salt: bigint }): Address {
  const outerSalt = keccak256(encodeAbiParameters([{ type: 'address' }, { type: 'uint256' }], [p.deployer, p.salt]))
  const initCode = concat([
    '0x3d604d80600a3d3981f3363d3d373d3d3d363d73',
    p.proxyLogic,
    '0x5af43d82803e903d91602b57fd5bf3',
    outerSalt,
  ])
  return getCreate2Address({ from: sepoliaAddresses.verifiableFactory, salt: outerSalt, bytecodeHash: keccak256(initCode) })
}

export async function readProxyLogic(client: PublicClient): Promise<Address> {
  return client.readContract({
    address: sepoliaAddresses.verifiableFactory,
    abi: verifiableFactoryAbi,
    functionName: 'proxyLogic',
  })
}

export async function hasCode(client: PublicClient, address: Address): Promise<boolean> {
  const code = await client.getCode({ address })
  return code !== undefined && code !== '0x'
}

/** deployProxy call for a PermissionedResolver; `setters` run inside initialize without role checks. */
export const resolverDeployCall = (salt: bigint, admin: Address, roleBitmap: bigint, setters: Hex[]) =>
  ({
    address: sepoliaAddresses.verifiableFactory,
    abi: verifiableFactoryAbi,
    functionName: 'deployProxy',
    args: [
      sepoliaAddresses.permissionedResolverImpl,
      salt,
      encodeFunctionData({ abi: permissionedResolverImplAbi, functionName: 'initialize', args: [admin, roleBitmap, setters] }),
    ],
  }) as const

/** deployProxy call for a UserRegistry with `rootAccount` holding `roleBitmap` on the root resource. */
export const userRegistryDeployCall = (salt: bigint, rootAccount: Address, roleBitmap: bigint) =>
  ({
    address: sepoliaAddresses.verifiableFactory,
    abi: verifiableFactoryAbi,
    functionName: 'deployProxy',
    args: [
      sepoliaAddresses.userRegistryImpl,
      salt,
      encodeFunctionData({ abi: userRegistryImplAbi, functionName: 'initialize', args: [rootAccount, roleBitmap] }),
    ],
  }) as const
