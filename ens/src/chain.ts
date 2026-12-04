// Clients and the one transaction helper every write goes through:
// simulate first, stop there in dry-run mode, else send, wait and log the hash.
import {
  BaseError,
  ContractFunctionRevertedError,
  createPublicClient,
  createWalletClient,
  formatEther,
  http,
  type Abi,
  type Account,
  type Address,
  type Hex,
  type PublicClient,
  type TransactionReceipt,
} from 'viem'
import { sepolia } from 'viem/chains'
import { config } from './config'

export const explorerTx = (hash: Hex) => `https://sepolia.etherscan.io/tx/${hash}`

let _public: PublicClient | undefined
export function publicClient(): PublicClient {
  _public ??= createPublicClient({ chain: sepolia, transport: http(config.rpcUrl(), { retryCount: 3 }) })
  return _public
}

export const walletClient = (account: Account) =>
  createWalletClient({ account, chain: sepolia, transport: http(config.rpcUrl(), { retryCount: 3 }) })

export type Call = {
  address: Address
  abi: Abi | readonly unknown[]
  functionName: string
  args?: readonly unknown[]
  value?: bigint
}

export type TxOptions = { dryRun: boolean; log?: (line: string) => void }

/** Short reason for a failed simulation: the custom error name when there is one. */
export function revertReason(err: unknown): string {
  if (err instanceof BaseError) {
    const revert = err.walk((e) => e instanceof ContractFunctionRevertedError)
    if (revert instanceof ContractFunctionRevertedError) {
      return revert.data?.errorName ? `${revert.data.errorName}(${(revert.data.args ?? []).join(', ')})` : revert.shortMessage
    }
    return err.shortMessage
  }
  return String(err)
}

/** A local account signs; a bare address can only be simulated (dry run without the key). */
export type Signer = Account | Address

/**
 * Simulate `call` as `account`; in dry-run mode report and stop, otherwise send
 * and wait. Returns the receipt, or undefined in dry-run mode.
 */
export async function send(account: Signer, call: Call, what: string, opts: TxOptions): Promise<TransactionReceipt | undefined> {
  const log = opts.log ?? console.log
  const client = publicClient()
  // A call to an address without code "succeeds" in simulation, so check first.
  const code = await client.getCode({ address: call.address })
  if (!code || code === '0x') {
    if (opts.dryRun) {
      log(`  [dry-run] ${what}: would call ${call.functionName} on ${call.address}, which an earlier step deploys`)
      return undefined
    }
    throw new Error(`${what}: no contract at ${call.address}`)
  }
  let request: unknown
  try {
    ;({ request } = await client.simulateContract({ account, ...(call as any) }))
  } catch (err) {
    if (opts.dryRun) {
      log(`  [dry-run] ${what}: would call ${call.functionName} on ${call.address}; simulation fails now: ${revertReason(err)} (expected if an earlier step has not run)`)
      return undefined
    }
    throw new Error(`${what}: simulation failed: ${revertReason(err)}`)
  }
  if (opts.dryRun) {
    log(`  [dry-run] ${what}: ${call.functionName} on ${call.address} from ${addressOf(account)} simulates OK`)
    return undefined
  }
  if (typeof account === 'string') throw new Error(`${what}: no key for ${account}; only dry runs are possible`)
  const hash = await walletClient(account).writeContract(request as any)
  log(`  ${what}: sent ${explorerTx(hash)}`)
  const receipt = await client.waitForTransactionReceipt({ hash })
  if (receipt.status !== 'success') throw new Error(`${what}: reverted in ${hash}`)
  return receipt
}

export const addressOf = (s: Signer): Address => (typeof s === 'string' ? s : s.address)

/** Plain ETH transfer, used to fund bot keys for gas. */
export async function sendEth(account: Signer, to: Address, value: bigint, what: string, opts: TxOptions) {
  const log = opts.log ?? console.log
  if (opts.dryRun) {
    log(`  [dry-run] ${what}: send ${formatEther(value)} ETH to ${to}`)
    return undefined
  }
  if (typeof account === 'string') throw new Error(`${what}: no key for ${account}; only dry runs are possible`)
  const hash = await walletClient(account).sendTransaction({ to, value })
  log(`  ${what}: sent ${explorerTx(hash)}`)
  return publicClient().waitForTransactionReceipt({ hash })
}
