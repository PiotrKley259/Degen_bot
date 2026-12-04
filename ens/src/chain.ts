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

const locks = new Map<string, Promise<unknown>>()

/** Run `fn` after every earlier call with the same key has settled (one nonce stream per account). */
export function withLock<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const prev = locks.get(key) ?? Promise.resolve()
  const run = prev.then(fn, fn)
  const tail = run.catch(() => undefined)
  locks.set(key, tail)
  void tail.then(() => {
    if (locks.get(key) === tail) locks.delete(key)
  })
  return run
}

export type BurstItem = { what: string } & ({ call: Call } | { transfer: { to: Address; value: bigint } })

/**
 * Send independent transactions back to back from one account: simulate every
 * contract call against the current state, send with consecutive nonces, then
 * wait for every receipt. Nothing is sent if any simulation fails. The items
 * must not depend on each other: each is simulated before the others are mined.
 */
export async function sendBurst(account: Account, items: BurstItem[], log: (line: string) => void = console.log): Promise<Hex[]> {
  if (items.length === 0) return []
  const client = publicClient()
  const prepared: ({ request: unknown } | { to: Address; value: bigint })[] = []
  for (const item of items) {
    if ('transfer' in item) {
      prepared.push(item.transfer)
      continue
    }
    const { call, what } = item
    const code = await client.getCode({ address: call.address })
    if (!code || code === '0x') throw new Error(`${what}: no contract at ${call.address}`)
    try {
      const { request } = await client.simulateContract({ account, ...(call as any) })
      prepared.push({ request })
    } catch (err) {
      throw new Error(`${what}: simulation failed: ${revertReason(err)}`)
    }
  }
  return withLock(account.address, async () => {
    const wallet = walletClient(account)
    let nonce = await client.getTransactionCount({ address: account.address, blockTag: 'pending' })
    const hashes: Hex[] = []
    for (const [i, p] of prepared.entries()) {
      const hash =
        'request' in p
          ? await wallet.writeContract({ ...(p.request as any), nonce: nonce++ })
          : await wallet.sendTransaction({ to: p.to, value: p.value, nonce: nonce++ })
      log(`  ${items[i]!.what}: sent ${explorerTx(hash)}`)
      hashes.push(hash)
    }
    const receipts = await Promise.all(hashes.map((hash) => client.waitForTransactionReceipt({ hash })))
    const failed = receipts.findIndex((r) => r.status !== 'success')
    if (failed >= 0) throw new Error(`${items[failed]!.what}: reverted in ${hashes[failed]}`)
    return hashes
  })
}

/** ETH transfer under the account lock; returns the hash once mined. */
export async function transferEth(account: Account, to: Address, value: bigint, what: string, log: (line: string) => void = console.log): Promise<Hex> {
  return withLock(account.address, async () => {
    const hash = await walletClient(account).sendTransaction({ to, value })
    log(`  ${what}: sent ${explorerTx(hash)}`)
    const receipt = await publicClient().waitForTransactionReceipt({ hash })
    if (receipt.status !== 'success') throw new Error(`${what}: reverted in ${hash}`)
    return hash
  })
}
