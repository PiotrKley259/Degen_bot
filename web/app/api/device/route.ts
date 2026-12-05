import { NextRequest, NextResponse } from 'next/server'
import { API_URL } from '@/lib/config'

const actions = new Map([
  ['den', 'den'], ['adopt', 'bots'], ['derive', 'venues/derive'],
  ['binance', 'venues/binance'], ['binanceAccount', 'venues/binance/account'],
  ['follow', 'follow'], ['fade', 'fade'], ['retire', 'retire'],
  ['accountDerive', 'account/derive'], ['accountBinance', 'account/binance'], ['accountForget', 'account/forget'],
  ['back', 'backings'], ['unback', 'backings/stop'],
])
// 'trades' and 'account' are reads of the wallet's own state: they need the session, and no request id
const operations = new Set(['status', 'challenge', 'login', 'logout', 'trades', 'account', ...actions.keys()])

function reply(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } })
}

/** Keep backend credentials in host-only HttpOnly cookies. Only these routes can use them. */
export async function POST(request: NextRequest) {
  const origin = request.headers.get('origin')
  let site: URL
  try { site = new URL(origin ?? '') } catch { return reply({ error: 'Missing origin.' }, 403) }
  const local = site.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(site.hostname)
  if (site.origin !== origin || site.host !== request.headers.get('host') || (!local && site.protocol !== 'https:')) {
    return reply({ error: 'Invalid origin.' }, 403)
  }
  if (request.headers.get('content-type')?.split(';')[0] !== 'application/json') {
    return reply({ error: 'Expected JSON.' }, 415)
  }
  const params = request.nextUrl.searchParams
  const op = params.get('op') ?? ''
  if (!operations.has(op)) return reply({ error: 'Unknown operation.' }, 404)
  const body = await request.json().catch(() => null)
  if (typeof body?.user !== 'string' || !/^0x[0-9a-fA-F]{40}$/.test(body.user)) {
    return reply({ error: 'Invalid wallet address.' }, 400)
  }
  const secure = !local
  const prefix = (secure ? '__Host-' : '') + 'degen-' + body.user.toLowerCase()
  const sessionName = prefix + '-device'
  const challengeName = prefix + '-challenge'
  const cookie = { path: '/', httpOnly: true, secure, sameSite: 'strict' as const }
  const headers = new Headers({ 'Content-Type': 'application/json', Origin: site.origin })
  const name = op === 'login' ? challengeName : sessionName
  const token = request.cookies.get(name)?.value
  if (op !== 'challenge') {
    if (op === 'status' && !token) return reply({ expires: null })
    if (op === 'logout' && !token) return reply({ revoked: true })
    if (!token) return reply({ error: 'Session ended. Remember this device again.' }, 401)
    headers.set('Authorization', 'Bearer ' + token)
  }

  const previous = request.cookies.get(sessionName)?.value
  if (op === 'login' && previous) headers.set('X-Previous-Device', previous)

  let path = actions.get(op) ?? op
  if (op === 'follow' || op === 'fade') {
    const call = params.get('call') ?? ''
    if (!/^[a-zA-Z0-9_-]{1,128}$/.test(call)) return reply({ error: 'Invalid call.' }, 400)
    path = 'calls/' + call + '/' + op
  }
  if (op === 'retire') {
    const label = params.get('bot') ?? ''
    if (!/^[a-z0-9]([a-z0-9-]{0,30}[a-z0-9])?$/.test(label)) return reply({ error: 'Invalid bot.' }, 400)
    path = 'bots/' + label + '/retire'
  }
  if (actions.has(op)) {
    headers.set('X-Request-Id', request.headers.get('x-request-id') ?? '')
  }

  let upstream: Response
  try {
    upstream = await fetch(API_URL + '/device/' + path, {
      method: 'POST', headers, body: JSON.stringify(body), redirect: 'error', cache: 'no-store',
    })
  } catch {
    return reply({ error: 'Could not reach the DegenBot backend.' }, 502)
  }
  if (op === 'status' && upstream.status === 401) return reply({ expires: null })
  const data = await upstream.json().catch(() => null)
  if (!upstream.ok) return reply({ error: data?.error?.message ?? 'Device request failed.' }, upstream.status)
  if (!data) return reply({ error: 'Invalid backend response.' }, 502)

  if (op === 'challenge' || op === 'login') {
    if (typeof data.token !== 'string' || !/^[0-9a-f]{64}$/.test(data.token)) {
      return reply({ error: 'Invalid backend credential.' }, 502)
    }
    const pending = op === 'challenge'
    const response = reply(pending ? { message: data.message } : { expires: data.expires, manage_bots: data.manage_bots === true })
    response.cookies.set(pending ? challengeName : sessionName, data.token, {
      ...cookie, maxAge: pending ? 300 : Math.max(0, data.expires - Math.floor(Date.now() / 1000)),
    })
    if (!pending) response.cookies.set(challengeName, '', { ...cookie, maxAge: 0 })
    return response
  }
  const response = reply(data)
  if (op === 'logout') response.cookies.set(sessionName, '', { ...cookie, maxAge: 0 })
  return response
}
