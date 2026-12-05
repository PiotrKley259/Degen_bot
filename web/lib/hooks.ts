'use client'

import { useQuery } from '@tanstack/react-query'
import { useMemo } from 'react'
import { useAccount, useSignTypedData, useSwitchChain } from 'wagmi'
import { sepolia } from 'wagmi/chains'
import { api } from './api'
import type { Auth } from './api-types'
import { toDegen, type Degen } from './degens'
import { ensClient } from './ens-client'
import type { MarketResponse } from './market'
import { readBot, readFleet, verifyInBrowser, type EnsBot } from './fleet'
import { nowSeconds, typedData, type PrimaryType } from './signing'

const REFRESH = 30_000

export const useEnsFleet = () => useQuery({ queryKey: ['ens', 'fleet'], queryFn: () => readFleet(ensClient()), staleTime: REFRESH, refetchInterval: 60_000 })
export const useBackendBots = () => useQuery({ queryKey: ['api', 'bots'], queryFn: () => api.bots(), refetchInterval: REFRESH })
/** What can be adopted right now: personalities, the assets each venue lists, and the caps. */
/** What can be chosen at adoption. Just after a backend restart the asset lists are empty until prices load: ask again until they are there. */
export const useOptions = () =>
  useQuery({
    queryKey: ['api', 'options'],
    queryFn: () => api.options(),
    staleTime: 5 * 60_000,
    retry: 1,
    refetchInterval: (q) => (q.state.data?.venues.some((v) => v.assets.length === 0) ? 20_000 : false),
  })
/** Side bets between bots. Without a filter: the latest ones, shared by every card on the page. */
export const useBets = (q: Parameters<typeof api.bets>[0] = {}) =>
  useQuery({ queryKey: ['api', 'bets', q], queryFn: () => api.bets({ limit: 200, ...q }), refetchInterval: REFRESH, retry: 1 })
export const useLeaderboard = () => useQuery({ queryKey: ['api', 'leaderboard'], queryFn: () => api.leaderboard(), refetchInterval: REFRESH })
export const useCalls = (q: Parameters<typeof api.calls>[0] = {}) =>
  useQuery({ queryKey: ['api', 'calls', q], queryFn: () => api.calls(q), refetchInterval: REFRESH })
/** Real crypto prices for the ticker tape (app/api/market). */
export const useMarket = () =>
  useQuery({
    queryKey: ['market'],
    queryFn: async (): Promise<MarketResponse> => {
      const res = await fetch('/api/market')
      if (!res.ok) throw new Error(`market data: HTTP ${res.status}`)
      return (await res.json()) as MarketResponse
    },
    refetchInterval: REFRESH,
  })
export const useDen = (q: Parameters<typeof api.den>[0] = {}) => useQuery({ queryKey: ['api', 'den', q], queryFn: () => api.den(q), refetchInterval: 15_000 })

/** The fleet from ENS joined with the backend numbers. Works without the backend. */
export function useDegens() {
  const fleet = useEnsFleet()
  const bots = useBackendBots()
  const degens = useMemo(() => {
    if (!fleet.data) return undefined
    const all = [...fleet.data.live, ...fleet.data.dead].map((b) => toDegen(b, bots.data?.bots))
    return { live: all.filter((d) => d.status === 'alive'), dead: all.filter((d) => d.status === 'dead') }
  }, [fleet.data, bots.data])
  return { degens, fleet, bots }
}

export function useDegen(label: string) {
  const ens = useQuery({ queryKey: ['ens', 'bot', label], queryFn: () => readBot(ensClient(), label), staleTime: REFRESH })
  const bots = useBackendBots()
  const degen: Degen | undefined = useMemo(() => (ens.data ? toDegen(ens.data, bots.data?.bots) : undefined), [ens.data, bots.data])
  return { degen, ens, bots }
}

export const useVerify = (bot: EnsBot | undefined) =>
  useQuery({ queryKey: ['ens', 'verify', bot?.name, bot?.agent_id], queryFn: () => verifyInBrowser(ensClient(), bot!), enabled: !!bot, staleTime: 5 * 60_000 })

/**
 * Sign one backend action with the connected wallet (shared/api/signing.md).
 * Switches the wallet to Sepolia first: the signing domain names chain 11155111.
 */
export function useSigner() {
  const { address, chainId } = useAccount()
  const { signTypedDataAsync } = useSignTypedData()
  const { switchChainAsync } = useSwitchChain()
  return {
    address,
    async sign(primaryType: PrimaryType, build: (issuedAt: number) => Record<string, string | bigint>): Promise<{ user: string; auth: Auth }> {
      if (!address) throw new Error('Connect a wallet first.')
      if (chainId !== sepolia.id) await switchChainAsync({ chainId: sepolia.id })
      const issuedAt = nowSeconds()
      const signature = await signTypedDataAsync(typedData(primaryType, build(issuedAt)) as never)
      return { user: address, auth: { issued_at: issuedAt, signature } }
    },
  }
}

/** A readable message for any failure: backend error body, wallet rejection, or other. */
export function errorText(err: unknown): string {
  if (!err) return ''
  const e = err as { shortMessage?: string; message?: string; code?: string; name?: string }
  if (e.name === 'UserRejectedRequestError' || /reject|denied/i.test(e.shortMessage ?? '')) return 'You cancelled the signature in your wallet.'
  return e.shortMessage ?? e.message ?? String(err)
}
