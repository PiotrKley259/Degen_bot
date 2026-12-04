// HTTP layer against a fake fleet: request validation, error bodies, status
// codes, and every response checked against its shared/ens schema.
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { ApiError } from '../src/fleet'
import { createApp, type FleetApi } from '../src/service/app'
import { SHARED_ENS_DIR, validator } from '../src/service/schemas'

const example = (file: string) => JSON.parse(readFileSync(`${SHARED_ENS_DIR}${file}`, 'utf8'))
const errorSchema = JSON.parse(readFileSync(new URL('../../shared/api/error.schema.json', import.meta.url), 'utf8'))

function fakeFleet(overrides: Partial<FleetApi> = {}): FleetApi {
  return {
    list: async () => example('bots.get.response.example.json'),
    spawn: async () => ({ created: true, body: example('bots.post.response.example.json') }),
    patch: async () => example('records.patch.response.example.json'),
    retire: async () => example('retire.post.response.example.json'),
    grantInboxWriter: async () => example('inbox-writers.post.response.example.json'),
    verify: async () => example('verify.get.response.example.json'),
    ...overrides,
  } as FleetApi
}

const json = (method: string, body?: unknown, headers: Record<string, string> = {}) => ({
  method,
  headers: { 'content-type': 'application/json', ...headers },
  ...(body === undefined ? {} : { body: typeof body === 'string' ? body : JSON.stringify(body) }),
})

function expectError(res: Response, payload: unknown, status: number, code: string) {
  expect(res.status).toBe(status)
  expect(payload).toMatchObject({ error: { code } })
  expect(Object.keys(payload as object)).toEqual(['error'])
  expect(Object.keys(errorSchema.properties.error.properties)).toEqual(expect.arrayContaining(Object.keys((payload as { error: object }).error)))
}

describe('ENS service HTTP API', () => {
  it('GET /bots returns a FleetResponse', async () => {
    const res = await createApp(fakeFleet()).request('/bots')
    expect(res.status).toBe(200)
    const v = validator('bots.get.response.schema.json')
    expect(v(await res.json()), JSON.stringify(v.errors)).toBe(true)
  })

  it('POST /bots validates the body against the shared schema', async () => {
    const app = createApp(fakeFleet())
    const ok = await app.request('/bots', json('POST', example('bots.post.request.example.json')))
    expect(ok.status).toBe(201)
    expect(validator('bots.post.response.schema.json')(await ok.json())).toBe(true)

    const bad = await app.request('/bots', json('POST', { ...example('bots.post.request.example.json'), label: 'Bad Label' }))
    expectError(bad, await bad.json(), 400, 'invalid_request')
    const missing = await app.request('/bots', json('POST', { label: 'chad' }))
    expectError(missing, await missing.json(), 400, 'invalid_request')
    const notJson = await app.request('/bots', json('POST', '{nope'))
    expectError(notJson, await notJson.json(), 400, 'invalid_request')
  })

  it('POST /bots answers 200 when the bot already existed', async () => {
    const app = createApp(fakeFleet({ spawn: async () => ({ created: false, body: { ...example('bots.post.response.example.json'), tx_hashes: [] } }) }))
    const res = await app.request('/bots', json('POST', example('bots.post.request.example.json')))
    expect(res.status).toBe(200)
  })

  it('maps ApiError to its status and code', async () => {
    const app = createApp(
      fakeFleet({
        spawn: async () => {
          throw new ApiError(409, 'label_taken', 'chad.degenbots.eth belongs to someone else')
        },
      }),
    )
    const res = await app.request('/bots', json('POST', example('bots.post.request.example.json')))
    expectError(res, await res.json(), 409, 'label_taken')
  })

  it('reports unexpected failures as 502 chain_error', async () => {
    const app = createApp(fakeFleet({ list: async () => Promise.reject(new Error('rpc down')) }), { log: () => {} })
    const res = await app.request('/bots')
    expectError(res, await res.json(), 502, 'chain_error')
  })

  it('PATCH records: only the four bot-writable keys, optional writer', async () => {
    let seen: unknown[] = []
    const app = createApp(fakeFleet({ patch: (async (...args: unknown[]) => ((seen = args), example('records.patch.response.example.json'))) as FleetApi['patch'] }))
    const ok = await app.request('/bots/chad/records', json('PATCH', { records: { 'degen-inbox': '[]' }, writer: 'tina' }))
    expect(ok.status).toBe(200)
    expect(seen).toEqual(['chad', { 'degen-inbox': '[]' }, 'tina'])
    expect(validator('records.patch.response.schema.json')(await ok.json())).toBe(true)
    const forbidden = await app.request('/bots/chad/records', json('PATCH', { records: { 'agent-context': 'hacked' } }))
    expectError(forbidden, await forbidden.json(), 400, 'invalid_request')
    const empty = await app.request('/bots/chad/records', json('PATCH', { records: {} }))
    expectError(empty, await empty.json(), 400, 'invalid_request')
  })

  it('retire accepts an empty body and caps the epitaph', async () => {
    const app = createApp(fakeFleet())
    const ok = await app.request('/bots/dave-1/retire', { method: 'POST' })
    expect(ok.status).toBe(200)
    expect(validator('retire.post.response.schema.json')(await ok.json())).toBe(true)
    const long = await app.request('/bots/dave-1/retire', json('POST', { epitaph: 'x'.repeat(141) }))
    expectError(long, await long.json(), 400, 'invalid_request')
  })

  it('inbox-writers and verify return their shared shapes', async () => {
    const app = createApp(fakeFleet())
    const grant = await app.request('/bots/chad/inbox-writers', json('POST', { writer: 'tina' }))
    expect(validator('inbox-writers.post.response.schema.json')(await grant.json())).toBe(true)
    const verify = await app.request('/bots/chad/verify')
    expect(validator('verify.get.response.schema.json')(await verify.json())).toBe(true)
  })

  it('rejects bad labels in the path and unknown routes', async () => {
    const app = createApp(fakeFleet())
    const bad = await app.request('/bots/BAD_LABEL/verify')
    expectError(bad, await bad.json(), 400, 'invalid_request')
    const none = await app.request('/nope')
    expectError(none, await none.json(), 404, 'not_found')
  })

  it('requires the bearer token when one is configured, except on /health', async () => {
    const app = createApp(fakeFleet(), { token: 's3cret' })
    expect((await app.request('/health')).status).toBe(200)
    const denied = await app.request('/bots')
    expectError(denied, await denied.json(), 401, 'unauthorized')
    expect((await app.request('/bots', { headers: { authorization: 'Bearer s3cret' } })).status).toBe(200)
  })
})
