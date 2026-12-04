// Read-only Sepolia RPC for the browser. The node URL (with its key) stays on
// the server; only methods needed to read ENS and balances are forwarded.
import { NextResponse, type NextRequest } from 'next/server'

const ALLOWED = new Set(['eth_call', 'eth_chainId', 'eth_blockNumber', 'eth_getBalance', 'eth_getCode', 'net_version'])
const MAX_BODY = 64 * 1024
const MAX_BATCH = 20

type RpcCall = { jsonrpc?: string; id?: unknown; method?: unknown; params?: unknown }

const rpcError = (id: unknown, message: string) => ({ jsonrpc: '2.0', id: id ?? null, error: { code: -32601, message } })

export async function POST(req: NextRequest) {
  const upstream = process.env.SEPOLIA_RPC_URL
  if (!upstream) return NextResponse.json(rpcError(null, 'SEPOLIA_RPC_URL is not set on the server'), { status: 503 })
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
  const res = await fetch(upstream, { method: 'POST', headers: { 'content-type': 'application/json' }, body: text, cache: 'no-store' })
  return new NextResponse(await res.text(), { status: res.status, headers: { 'content-type': 'application/json' } })
}
