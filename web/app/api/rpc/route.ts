// Read-only Sepolia RPC for the browser. The node URL (with its key) stays on
// the server; only methods needed to read ENS and balances are forwarded.
import { NextResponse, type NextRequest } from 'next/server'
import { sepolia } from 'viem/chains'

const ALLOWED = new Set(['eth_call', 'eth_chainId', 'eth_blockNumber', 'eth_getBalance', 'eth_getCode', 'net_version'])
const MAX_BODY = 64 * 1024
const MAX_BATCH = 20

type RpcCall = { jsonrpc?: string; id?: unknown; method?: unknown; params?: unknown }

const rpcError = (id: unknown, message: string) => ({ jsonrpc: '2.0', id: id ?? null, error: { code: -32601, message } })

export async function POST(req: NextRequest) {
  const upstream = process.env.SEPOLIA_RPC_URL

  const text = await req.text()
  if (text.length > MAX_BODY) return NextResponse.json(rpcError(null, 'request too large'), { status: 413 })
  let body: RpcCall | RpcCall[]
  try {
    body = JSON.parse(text) as RpcCall | RpcCall[]
  } catch {
    return NextResponse.json(rpcError(null, 'invalid JSON'), { status: 400 })
  }
  const calls = Array.isArray(body) ? body : [body]
  if (calls.length === 0 || calls.length > MAX_BATCH) return NextResponse.json(rpcError(null, `send 1 to ${MAX_BATCH} calls`), { status: 400 })
  const refused = calls.find((c) => typeof c.method !== 'string' || !ALLOWED.has(c.method))
  if (refused) return NextResponse.json(rpcError(refused.id, `method ${String(refused.method)} is not allowed here`), { status: 403 })
  // Some Sepolia providers reject JSON-RPC batches or disable a method. Send calls
  // individually and try viem's Sepolia endpoint when the configured node fails.
  const fallback = sepolia.rpcUrls.default.http[0]
  const endpoints = [...new Set([upstream, fallback].filter((url): url is string => !!url))]
  const results = await Promise.all(calls.map(async (call) => {
    for (const endpoint of endpoints) {
      try {
        const res = await fetch(endpoint, {
          method: 'POST', headers: { 'content-type': 'application/json' },
          body: JSON.stringify(call), cache: 'no-store',
        })
        const data = await res.json()
        if (res.ok && data?.jsonrpc === '2.0' && data?.id === call.id &&
            (data.result !== undefined || (data.error && data.error.code !== -32601))) return data
      } catch {
        // Try the next endpoint.
      }
    }
    return { jsonrpc: '2.0', id: call.id ?? null, error: { code: -32000, message: 'Sepolia RPC unavailable. Please try again.' } }
  }))
  return NextResponse.json(Array.isArray(body) ? results : results[0], { headers: { 'cache-control': 'no-store' } })
}
