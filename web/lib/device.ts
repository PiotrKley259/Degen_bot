'use client'

import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useAccount } from 'wagmi'

type Operation = 'challenge' | 'login' | 'status' | 'logout' | 'den' | 'follow' | 'fade'
type Body = { user: string; signature?: string; to?: string; text?: string; amount_usd?: number }
export type DeviceStatus = { expires: number | null }

export async function deviceRequest<T>(op: Operation, body: Body, call?: string): Promise<T> {
  const params = new URLSearchParams({ op })
  if (call) params.set('call', call)
  const headers = new Headers({ 'Content-Type': 'application/json' })
  if (op === 'den' || op === 'follow' || op === 'fade') headers.set('X-Request-Id', crypto.randomUUID())
  const response = await fetch('/api/device?' + params, {
    method: 'POST', headers, body: JSON.stringify(body), credentials: 'same-origin', cache: 'no-store',
  })
  const data = await response.json()
  if (!response.ok) throw new Error(data.error ?? 'Device request failed.')
  return data as T
}

export function useDevice() {
  const { address } = useAccount()
  const client = useQueryClient()
  const supported = typeof window !== 'undefined' && window.isSecureContext
  const options = {
    queryKey: ['device-session', address?.toLowerCase()],
    queryFn: () => deviceRequest<DeviceStatus>('status', { user: address! }),
    staleTime: 15_000,
    retry: false,
  }
  const query = useQuery({ ...options, enabled: !!address && supported })
  return {
    address,
    supported,
    expires: query.data?.expires,
    loading: query.isPending,
    error: query.error,
    setStatus: (value: DeviceStatus) => client.setQueryData(options.queryKey, value),
    async active() {
      if (!address) throw new Error('Connect a wallet first.')
      if (!supported) return false
      const { expires } = await client.fetchQuery(options)
      return expires !== null && expires * 1000 > Date.now()
    },
  }
}
