// Backend API client (shared/api). GETs are public; POSTs carry a signature.
import { API_URL } from './config'
import type {
  AdoptRequest,
  AdoptResponse,
  BotsResponse,
  CallActionRequest,
  CallActionResponse,
  CallsResponse,
  DenPostRequest,
  DenPostResponse,
  DenResponse,
  Grave,
  LeaderboardResponse,
  LinkBinanceRequest,
  LinkDeriveRequest,
  VenueLink,
} from './api-types'

/** A failed backend call, with the code from the shared error body when there is one. */
export class ApiFailure extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message)
  }
}

type Query = Record<string, string | number | undefined | null>

async function request<T>(method: 'GET' | 'POST', path: string, opts: { query?: Query; body?: unknown } = {}): Promise<T> {
  const qs = Object.entries(opts.query ?? {})
    .filter(([, v]) => v !== undefined && v !== null && v !== '')
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`)
    .join('&')
  let res: Response
  try {
    res = await fetch(`${API_URL}${path}${qs ? `?${qs}` : ''}`, {
      method,
      headers: opts.body === undefined ? undefined : { 'content-type': 'application/json' },
      body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
    })
  } catch {
    throw new ApiFailure(0, 'offline', `The backend at ${API_URL} is not reachable.`)
  }
  const text = await res.text()
  let json: unknown
  try {
    json = text ? JSON.parse(text) : undefined
  } catch {
    json = undefined
  }
  if (!res.ok) {
    const err = (json as { error?: { code?: string; message?: string } } | undefined)?.error
    throw new ApiFailure(res.status, err?.code ?? `http_${res.status}`, err?.message ?? `${method} ${path} failed with HTTP ${res.status}`)
  }
  return json as T
}

// TODO(contract): these three shapes move to api-types.ts once shared/api carries them.
export type OptionsResponse = {
  personas: { key: string; name: string; summary: string }[]
  venues: { venue: string; assets: string[] }[]
  limits: { max_bots_per_user: number; display_name_max: number; voice_max: number; assets_max: number }
}
export type RetireRequest = Pick<AdoptRequest, 'user' | 'auth'>
export type RetireResponse = { grave: Grave; orders_closed: number; orders_failed: number }

export const api = {
  health: () => request<{ mock: boolean }>('GET', '/health'),
  bots: (owner?: string) => request<BotsResponse>('GET', '/bots', { query: { owner } }),
  calls: (q: { bot?: string; status?: string; limit?: number; cursor?: string } = {}) => request<CallsResponse>('GET', '/calls', { query: q }),
  den: (q: { bot?: string; call_id?: string; limit?: number; cursor?: string } = {}) => request<DenResponse>('GET', '/den', { query: q }),
  leaderboard: () => request<LeaderboardResponse>('GET', '/leaderboard'),
  options: () => request<OptionsResponse>('GET', '/options'),
  adopt: (body: AdoptRequest) => request<AdoptResponse>('POST', '/bots', { body }),
  retire: (label: string, body: RetireRequest) => request<RetireResponse>('POST', `/bots/${encodeURIComponent(label)}/retire`, { body }),
  follow: (callId: string, body: CallActionRequest) => request<CallActionResponse>('POST', `/calls/${encodeURIComponent(callId)}/follow`, { body }),
  fade: (callId: string, body: CallActionRequest) => request<CallActionResponse>('POST', `/calls/${encodeURIComponent(callId)}/fade`, { body }),
  postDen: (body: DenPostRequest) => request<DenPostResponse>('POST', '/den', { body }),
  linkDerive: (body: LinkDeriveRequest) => request<VenueLink>('POST', '/venues/derive', { body }),
  linkBinance: (body: LinkBinanceRequest) => request<VenueLink>('POST', '/venues/binance', { body }),
}
