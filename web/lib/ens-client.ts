// Read-only Sepolia client for the browser, through the same-origin /api/rpc proxy.
import { createPublicClient, http, type PublicClient } from 'viem'
import { sepolia } from 'viem/chains'

let client: PublicClient | undefined

export function ensClient(): PublicClient {
  if (!client) {
    const url = typeof window === 'undefined' ? process.env.SEPOLIA_RPC_URL : `${window.location.origin}/api/rpc`
    client = createPublicClient({ chain: sepolia, transport: http(url, { batch: { wait: 16, batchSize: MAX_BATCH } }) })
  }
  return client
}

const MAX_BATCH = 20
