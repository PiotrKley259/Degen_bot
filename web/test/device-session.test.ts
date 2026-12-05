import { QueryClient } from '@tanstack/react-query'
import { afterEach, expect, it, vi } from 'vitest'
import { useDevice } from '../lib/device'

const user = '0x' + '12'.repeat(20)
const wallet = vi.hoisted(() => ({ sign: vi.fn(), current: '' }))
const client = new QueryClient()
vi.mock('@tanstack/react-query', async original => ({
  ...await original<typeof import('@tanstack/react-query')>(),
  useQuery: () => ({}), useQueryClient: () => client,
}))
vi.mock('wagmi', () => ({
  useAccount: () => ({ address: user }), useConfig: () => ({}),
  useSwitchChain: () => ({}), useSignMessage: () => ({ signMessageAsync: wallet.sign }),
}))
vi.mock('wagmi/actions', () => ({ getAccount: () => ({ address: wallet.current, chainId: 11155111 }) }))

function browser(initialScope?: boolean) {
  wallet.current = user
  wallet.sign.mockResolvedValue('signature')
  let scope = initialScope
  const writes: string[] = []
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    const op = new URL(url, 'https://example.com').searchParams.get('op')!
    if (op === 'challenge') return Response.json({ message: 'Sign in' })
    if (op === 'login') scope = true
    if (op === 'logout') scope = undefined
    if (['login', 'status', 'logout'].includes(op)) {
      return Response.json({ expires: scope === undefined ? null : Date.now() / 1000 + 600, manage_bots: scope })
    }
    expect(JSON.parse(String(init.body)).user).toBe(user)
    writes.push(op)
    return Response.json({})
  })
  return writes
}

afterEach(() => { client.clear(); vi.unstubAllGlobals(); vi.clearAllMocks() })

it('signs once for simultaneous first actions, then restores trust after reload', async () => {
  const writes = browser()
  const device = useDevice()
  await Promise.all([device.run('den', { to: 'chad', text: 'hi' }), device.run('follow', {}, 'call1')])
  client.clear()
  await useDevice().run('retire', {}, 'my-bot')
  expect(wallet.sign).toHaveBeenCalledTimes(1)
  expect(writes.sort()).toEqual(['den', 'follow', 'retire'])
})

it('reuses a legacy grant for chat and upgrades it on the first management action', async () => {
  browser(false)
  const device = useDevice()
  await device.run('den', { to: 'chad', text: 'hi' })
  expect(wallet.sign).not.toHaveBeenCalled()
  await device.run('binanceAccount', { bot: 'chad', operation: 'check connection' })
  expect(wallet.sign).toHaveBeenCalledTimes(1)
})

it('does not submit a pending action if the owner cancels or switches accounts', async () => {
  const writes = browser()
  const device = useDevice()
  wallet.sign.mockRejectedValueOnce(new Error('Cancelled'))
  await expect(device.run('fade', {}, 'call1')).rejects.toThrow('Cancelled')
  wallet.sign.mockImplementationOnce(async () => { wallet.current = ''; return 'signature' })
  await expect(device.run('fade', {}, 'call1')).rejects.toThrow('Reconnect')
  expect(writes).toEqual([])
})
