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
