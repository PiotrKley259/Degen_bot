// HTTP API of the ENS service (shared/ens): called by the backend only.
import { Hono, type Context } from 'hono'
import { ConfigError } from '../config'
import { ApiError, type Fleet } from '../fleet'
import { describeErrors, validator } from './schemas'

const LABEL = /^[a-z0-9]([a-z0-9-]{0,30}[a-z0-9])?$/

export type FleetApi = Pick<Fleet, 'list' | 'spawn' | 'patch' | 'retire' | 'grantInboxWriter' | 'verify'>

const errorBody = (code: string, message: string) => ({ error: { code, message } })

export function createApp(fleet: FleetApi, opts: { token?: string; log?: (line: string) => void } = {}) {
  const log = opts.log ?? ((line: string) => console.error(line))
  const app = new Hono()

  if (opts.token) {
    const expected = `Bearer ${opts.token}`
    app.use('*', async (c, next) => {
      if (c.req.path !== '/health' && c.req.header('authorization') !== expected)
        return c.json(errorBody('unauthorized', 'missing or wrong bearer token'), 401)
      return next()
    })
  }

  app.onError((err, c) => {
    if (err instanceof ApiError) return c.json(errorBody(err.code, err.message), err.status)
    if (err instanceof ConfigError) return c.json(errorBody('not_ready', err.message), 503)
    log(`ENS service error on ${c.req.method} ${c.req.path}: ${err instanceof Error ? (err.stack ?? err.message) : String(err)}`)
    return c.json(errorBody('chain_error', err instanceof Error ? err.message : String(err)), 502)
  })
  app.notFound((c) => c.json(errorBody('not_found', `no route ${c.req.method} ${c.req.path}`), 404))

  /** Parsed JSON body checked against a shared schema; an empty body counts as {}. */
  async function body<T>(c: Context, schemaFile: string): Promise<T> {
    const text = await c.req.text()
    let parsed: unknown
    try {
      parsed = text.trim() ? JSON.parse(text) : {}
    } catch {
      throw new ApiError(400, 'invalid_request', 'body is not JSON')
    }
    const v = validator(schemaFile)
    if (!v(parsed)) throw new ApiError(400, 'invalid_request', describeErrors(v))
    return parsed as T
  }

  function label(c: Context, param = 'label'): string {
    const l = c.req.param(param) ?? ''
    if (!LABEL.test(l)) throw new ApiError(400, 'invalid_request', `bad label ${JSON.stringify(l)}`)
    return l
  }

  app.get('/health', (c) => c.json({ ok: true }))

  app.get('/bots', async (c) => c.json(await fleet.list()))

  app.post('/bots', async (c) => {
    const req = await body<Parameters<FleetApi['spawn']>[0]>(c, 'bots.post.request.schema.json')
    const { created, body: res } = await fleet.spawn(req)
    return c.json(res, created ? 201 : 200)
  })

  app.patch('/bots/:label/records', async (c) => {
    const l = label(c)
    const req = await body<{ records: Record<string, string>; writer?: string }>(c, 'records.patch.request.schema.json')
    return c.json(await fleet.patch(l, req.records, req.writer))
  })

  app.post('/bots/:label/retire', async (c) => {
    const l = label(c)
    const req = await body<{ epitaph?: string }>(c, 'retire.post.request.schema.json')
    return c.json(await fleet.retire(l, req.epitaph))
  })

  app.post('/bots/:label/inbox-writers', async (c) => {
    const l = label(c)
    const req = await body<{ writer: string }>(c, 'inbox-writers.post.request.schema.json')
    return c.json(await fleet.grantInboxWriter(l, req.writer))
  })

  app.get('/bots/:label/verify', async (c) => c.json(await fleet.verify(label(c))))

  return app
}
