import { afterEach, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { POST } from '../app/api/device/route'

const origin = 'https://app.example'
const user = '0x' + '12'.repeat(20)
const token = 'ab'.repeat(32)
const prefix = '__Host-degen-' + user

function post(op: string, extra: Record<string, string> = {}) {
  return POST(new NextRequest(origin + '/api/device?op=' + op, {
    method: 'POST', headers: { origin, host: 'app.example', 'content-type': 'application/json', ...extra },
    body: JSON.stringify({ user }),
  }))
}

afterEach(() => vi.unstubAllGlobals())

it('keeps challenge and session tokens out of JavaScript and isolates wallets', async () => {
  const upstream = vi.fn().mockResolvedValueOnce(Response.json({ message: 'sign in', token }))
    .mockResolvedValueOnce(Response.json({ token, expires: Math.floor(Date.now() / 1000) + 604800 }))
  vi.stubGlobal('fetch', upstream)
  const challenge = await post('challenge')
  expect(await challenge.json()).toEqual({ message: 'sign in' })
  expect(challenge.cookies.get(prefix + '-challenge')).toMatchObject({ value: token, secure: true, httpOnly: true, sameSite: 'strict' })
  const login = await post('login', { cookie: prefix + '-challenge=' + token })
  expect((await login.json()).token).toBeUndefined()
  expect(login.cookies.get(prefix + '-device')?.value).toBe(token)
  expect(await (await post('status', { cookie: '__Host-degen-another-device=' + token })).json()).toEqual({ expires: null })
  expect(upstream).toHaveBeenCalledTimes(2)
})

it('blocks cross-origin writes and unknown routes', async () => {
  const upstream = vi.fn()
  vi.stubGlobal('fetch', upstream)
  expect((await post('den', { origin: 'https://other.example' })).status).toBe(403)
  expect((await post('venues')).status).toBe(404)
  expect((await post('adopt')).status).toBe(401)
  expect((await post('den')).status).toBe(401)
  expect(upstream).not.toHaveBeenCalled()
})

it('forwards only the allowed management paths with the session and action ID', async () => {
  const upstream = vi.fn().mockImplementation(() => Promise.resolve(Response.json({})))
  vi.stubGlobal('fetch', upstream)
  for (const [op, path] of [
    ['adopt', 'bots'], ['retire&bot=chad', 'bots/chad/retire'], ['derive', 'venues/derive'],
    ['binance', 'venues/binance'], ['binanceAccount', 'venues/binance/account'],
  ]) {
    const id = crypto.randomUUID()
    expect((await post(op!, { cookie: prefix + '-device=' + token, 'x-request-id': id })).status).toBe(200)
    const [url, init] = upstream.mock.calls.at(-1)!
    expect(url).toMatch(new RegExp('/device/' + path + '$'))
    expect(init.headers.get('Authorization')).toBe('Bearer ' + token)
    expect(init.headers.get('X-Request-Id')).toBe(id)
  }
  expect((await post('retire&bot=../admin', { cookie: prefix + '-device=' + token })).status).toBe(400)
})
