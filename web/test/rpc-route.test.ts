import { afterEach, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { POST } from '../app/api/rpc/route'

afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals() })

it('splits batches and retries a missing method on the Sepolia fallback', async () => {
  vi.stubEnv('SEPOLIA_RPC_URL', 'https://broken.example')
  const fetcher = vi.fn(async (url: string, init: RequestInit) => {
    const call = JSON.parse(String(init.body))
    expect(Array.isArray(call)).toBe(false)
    return Response.json(url === 'https://broken.example'
      ? { jsonrpc: '2.0', id: call.id, error: { code: -32601, message: 'Method unavailable' } }
      : { jsonrpc: '2.0', id: call.id, result: '0x1234' })
  })
  vi.stubGlobal('fetch', fetcher)
  const calls = [1, 2].map(id => ({ jsonrpc: '2.0', id, method: 'eth_call', params: [] }))
  const response = await POST(new NextRequest('https://app.example/api/rpc', { method: 'POST', body: JSON.stringify(calls) }))
  expect(await response.json()).toEqual(calls.map(c => ({ jsonrpc: '2.0', id: c.id, result: '0x1234' })))
  expect(fetcher).toHaveBeenCalledTimes(4)
})

it('takes a fleet-sized batch, and says so plainly when a body is too large', async () => {
  vi.stubEnv('SEPOLIA_RPC_URL', 'https://node.example')
  vi.stubGlobal('fetch', vi.fn(async (_: string, init: RequestInit) => Response.json({ jsonrpc: '2.0', id: JSON.parse(String(init.body)).id, result: '0x' })))
  const post = (body: string) => POST(new NextRequest('https://app.example/api/rpc', { method: 'POST', body }))
  // twelve resolver calls of 10 KB each: more than the old 64 KB limit
  const batch = Array.from({ length: 12 }, (_, id) => ({ jsonrpc: '2.0', id, method: 'eth_call', params: [{ to: '0x00', data: '0x' + 'ab'.repeat(5_000) }, 'latest'] }))
  const ok = await post(JSON.stringify(batch))
  expect(ok.status).toBe(200)
  expect(await ok.json()).toHaveLength(12)
  const refused = await post(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'eth_call', params: ['0x' + 'ab'.repeat(600_000)] }))
  expect(refused.status).toBe(413)
  const { error } = await refused.json()
  expect(error.code).toBe(-32600) // not -32601, which the app reads as "the method eth_call does not exist"
  expect(error.message).toMatch(/too large/)
})
