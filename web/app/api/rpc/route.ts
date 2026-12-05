// Read-only Sepolia RPC for the browser. The node URL (with its key) stays on
// the server; only methods needed to read ENS and balances are forwarded.
import { NextResponse, type NextRequest } from 'next/server'
import { sepolia } from 'viem/chains'

const ALLOWED = new Set(['eth_call', 'eth_chainId', 'eth_blockNumber', 'eth_getBalance', 'eth_getCode', 'net_version'])
// A fleet read batches one resolver call per bot, each carrying all its record lookups: it grows
// with the fleet. 64 KB was passed once there were about ten names; the node itself takes megabytes.
const MAX_BODY = 1024 * 1024
const MAX_BATCH = 20

type RpcCall = { jsonrpc?: string; id?: unknown; method?: unknown; params?: unknown }

// -32600 invalid request, -32601 method not found: a wrong code here shows up in the app as a wrong message
const rpcError = (id: unknown, message: string, code = -32600) => ({ jsonrpc: '2.0', id: id ?? null, error: { code, message } })

export async function POST(req: NextRequest) {
  const upstream = process.env.SEPOLIA_RPC_URL

  const text = await req.text()
  if (text.length > MAX_BODY) return NextResponse.json(rpcError(null, `request too large: ${text.length} bytes, the limit is ${MAX_BODY}`), { status: 413 })
  let body: RpcCall | RpcCall[]
  try {
    body = JSON.parse(text) as RpcCall | RpcCall[]
  } catch {
    return NextResponse.json(rpcError(null, 'invalid JSON', -32700), { status: 400 })
  }
  const calls = Array.isArray(body) ? body : [body]
  if (calls.length === 0 || calls.length > MAX_BATCH) return NextResponse.json(rpcError(null, `send 1 to ${MAX_BATCH} calls`), { status: 400 })
  const refused = calls.find((c) => typeof c.method !== 'string' || !ALLOWED.has(c.method))
  if (refused) return NextResponse.json(rpcError(refused.id, `method ${String(refused.method)} is not allowed here`, -32601), { status: 403 })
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
