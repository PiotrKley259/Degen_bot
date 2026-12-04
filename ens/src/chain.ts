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

/**
 * Simulate `call` as `account`; in dry-run mode report and stop, otherwise send
 * and wait. Returns the receipt, or undefined in dry-run mode.
 */
export async function send(account: Account, call: Call, what: string, opts: TxOptions): Promise<TransactionReceipt | undefined> {
  const log = opts.log ?? console.log
  const client = publicClient()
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
    log(`  [dry-run] ${what}: ${call.functionName} on ${call.address} from ${account.address} simulates OK`)
    return undefined
  }
  const hash = await walletClient(account).writeContract(request as any)
  log(`  ${what}: sent ${explorerTx(hash)}`)
  const receipt = await client.waitForTransactionReceipt({ hash })
  if (receipt.status !== 'success') throw new Error(`${what}: reverted in ${hash}`)
  return receipt
}

/** Plain ETH transfer, used to fund bot keys for gas. */
export async function sendEth(account: Account, to: Address, value: bigint, what: string, opts: TxOptions) {
  const log = opts.log ?? console.log
  if (opts.dryRun) {
    log(`  [dry-run] ${what}: send ${formatEther(value)} ETH to ${to}`)
    return undefined
  }
  const hash = await walletClient(account).sendTransaction({ to, value })
  log(`  ${what}: sent ${explorerTx(hash)}`)
  return publicClient().waitForTransactionReceipt({ hash })
}
