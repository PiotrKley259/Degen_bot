'use client'

import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useAccount, useConfig, useSignMessage, useSwitchChain } from 'wagmi'
import { getAccount } from 'wagmi/actions'
import { sepolia } from 'wagmi/chains'
import type { BinanceAccountOperation } from './api'
import type {
  AccountResponse, AdoptRequest, AdoptResponse, CallActionResponse, DenPostResponse, LinkBinanceRequest,
  LinkDeriveRequest, RetireResponse, TradesResponse, VenueLink,
} from './api-types'

type Input<T> = Omit<T, 'user' | 'auth'>
type Actions = {
  den: [{ to: string; text: string }, DenPostResponse]
  follow: [{ amount_usd?: number }, CallActionResponse]
  fade: [{ amount_usd?: number }, CallActionResponse]
  adopt: [Input<AdoptRequest>, AdoptResponse]
  retire: [Record<string, never>, RetireResponse]
  derive: [Input<LinkDeriveRequest>, VenueLink]
  binance: [Input<LinkBinanceRequest>, VenueLink]
  accountDerive: [{ wallet: string; subaccount_id: number; bankroll_usd: number; max_bet_usd: number }, AccountResponse]
  accountBinance: [{ api_key: string; api_secret: string; bankroll_usd: number; max_bet_usd: number }, AccountResponse]
  accountForget: [{ venue: 'derive' | 'binance' }, AccountResponse]
  back: [{ bot: string; stake_usd: number }, AccountResponse]
  unback: [{ bot: string }, AccountResponse]
  binanceAccount: [{ bot: string; operation: BinanceAccountOperation; api_key?: string; api_secret?: string }, { connected: boolean; message: string }]
}
type Action = keyof Actions
type Control = 'challenge' | 'login' | 'status' | 'logout' | 'trades' | 'account'
type DeviceStatus = { expires: number | null; manage_bots?: boolean }

class DeviceError extends Error {
  constructor(readonly status: number, message: string) { super(message) }
}

async function request<T>(op: Action | Control, body: { user: string }, target?: string, requestId?: string): Promise<T> {
  const params = new URLSearchParams({ op })
  if (target) params.set(op === 'retire' ? 'bot' : 'call', target)
  const headers = new Headers({ 'Content-Type': 'application/json' })
  if (requestId) headers.set('X-Request-Id', requestId)
  const response = await fetch('/api/device?' + params, {
    method: 'POST', headers, body: JSON.stringify(body), credentials: 'same-origin', cache: 'no-store',
  })
  const data = await response.json()
  if (!response.ok) throw new DeviceError(response.status, data.error ?? 'Device request failed.')
  return data as T
}

/**
 * The connected wallet's own trades and performance. Private: the backend answers only to this
 * wallet's device session, so nothing is asked before the device is remembered.
 */
export function useMyTrades() {
  const device = useDevice()
  const client = useQueryClient()
  const user = device.address
  const active = !!device.expires && device.expires * 1000 > Date.now()
  return useQuery({
    queryKey: ['device-trades', user?.toLowerCase()],
    queryFn: async () => {
      try {
        return await request<TradesResponse>('trades', { user: user! })
      } catch (error) {
        // the session ended on the backend: show the sign-in again
        if (error instanceof DeviceError && error.status === 401) client.setQueryData(['device-session', user?.toLowerCase()], { expires: null })
        throw error
      }
    },
    enabled: !!user && device.supported && active,
    refetchInterval: 30_000,
    retry: false,
  })
}

/**
 * The connected wallet's own testnet accounts and the bots it backs. Private, like its trades.
 * Every change answers with the full state, which `set` puts in place of the cached one.
 */
export function useMyAccount() {
  const device = useDevice()
  const client = useQueryClient()
  const user = device.address
  const active = !!device.expires && device.expires * 1000 > Date.now()
  const queryKey = ['device-account', user?.toLowerCase()]
  const query = useQuery({
    queryKey,
    queryFn: () => request<AccountResponse>('account', { user: user! }),
    enabled: !!user && device.supported && active,
    staleTime: 15_000,
    retry: false,
  })
  return { ...query, active, set: (state: AccountResponse) => client.setQueryData(queryKey, state) }
}

export function useDevice() {
  const { address } = useAccount()
  const config = useConfig()
  const { switchChainAsync } = useSwitchChain()
  const { signMessageAsync } = useSignMessage()
  const client = useQueryClient()
  const supported = typeof window !== 'undefined' && window.isSecureContext
  const queryKey = ['device-session', address?.toLowerCase()]
  const options = {
    queryKey, queryFn: () => request<DeviceStatus>('status', { user: address! }),
    staleTime: 15_000, retry: false,
  }
  const query = useQuery({ ...options, enabled: !!address && supported })

  function currentOwner() {
    if (!address || getAccount(config).address !== address) throw new Error('Reconnect the selected wallet and try again.')
    return address
  }

  async function remember() {
    const user = currentOwner()
    // All forms for this wallet share one in-flight sign-in, even on simultaneous clicks.
    return client.fetchQuery({
      queryKey: ['device-login', user.toLowerCase()], gcTime: 0, staleTime: 0, retry: false,
      queryFn: async () => {
        if (getAccount(config).chainId !== sepolia.id) await switchChainAsync({ chainId: sepolia.id })
        const challenge = { user: currentOwner(), manage_bots: true }
        const { message } = await request<{ message: string }>('challenge', challenge)
        const signature = await signMessageAsync({ account: currentOwner(), message })
        const login = { user: currentOwner(), signature }
        await request<DeviceStatus>('login', login)
        const status = await request<DeviceStatus>('status', { user })
        if (!status.expires || !status.manage_bots) throw new Error('Device sign-in could not be saved. Check that this site can use cookies and that the backend supports bot management.')
        await client.cancelQueries({ queryKey, exact: true })
        client.setQueryData(queryKey, status)
        return status
      },
    })
  }

  return {
    address, supported, expires: query.data?.expires, loading: query.isPending, error: query.error,
    remember,
    async forget() {
      await request('logout', { user: currentOwner() })
      await client.cancelQueries({ queryKey, exact: true })
      client.setQueryData(queryKey, { expires: null })
    },
    async run<A extends Action>(op: A, input: Actions[A][0], target?: string): Promise<Actions[A][1]> {
      currentOwner()
      const status = await client.fetchQuery(options)
      const management = op !== 'den' && op !== 'follow' && op !== 'fade'
      if (!status.expires || status.expires * 1000 <= Date.now() || (management && !status.manage_bots)) await remember()
      try {
        return await request(op, { ...input, user: currentOwner() }, target, crypto.randomUUID())
      } catch (error) {
        if (error instanceof DeviceError && error.status === 401) client.setQueryData(queryKey, { expires: null })
        throw error
      }
    },
  }
}
