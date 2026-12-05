'use client'

import { useMutation, useQueryClient } from '@tanstack/react-query'
import Link from 'next/link'
import { useEffect, useId, useRef, useState } from 'react'
import { getAddress, type Address } from 'viem'
import { useAccount, useSignMessage, useSignTypedData, useSwitchChain } from 'wagmi'
import { sepolia } from 'wagmi/chains'
import { Card } from '@/components/States'
import type { AccountResponse, Bot } from '@/lib/api-types'
import { DeriveSession, keyDays, registration } from '@/lib/derive-session'
import { useDevice, useMyAccount } from '@/lib/device'
import { usd } from '@/lib/format'
import { errorText } from '@/lib/hooks'

const inputClass = 'block w-full rounded-md border border-line bg-bg p-2 font-mono text-sm'
const VENUE = { derive: 'Derive testnet', binance: 'Binance Demo' } as const
type VenueKey = keyof typeof VENUE

function number(text: string) {
  const value = Number(text)
  return text.trim() !== '' && value > 0 ? value : null
}

/** The wallet's own testnet accounts and the bots it backs, with the forms to change them. */
export function MyAccount() {
  const account = useMyAccount()
  const device = useDevice()
  const trades = useQueryClient()
  const [adding, setAdding] = useState<VenueKey | null>(null)
  const change = useMutation({
    mutationFn: (job: { op: 'accountForget'; venue: VenueKey } | { op: 'unback'; bot: string }) =>
      job.op === 'unback' ? device.run('unback', { bot: job.bot }) : device.run('accountForget', { venue: job.venue }),
    onSuccess: (state) => account.set(state),
  })
  if (!account.active) return null
  const state = account.data
  const linked = new Set(state?.accounts.map((a) => a.venue))
  const free = (Object.keys(VENUE) as VenueKey[]).filter((v) => !linked.has(v))
  return (
    <section id="account" aria-labelledby="account-h" className="scroll-mt-24 space-y-3">
      <h2 id="account-h" className="text-xl font-bold">Your testnet account</h2>
      <p className="max-w-2xl text-sm text-muted">
        Link a testnet account to follow or fade any proposal and to back a bot, without adopting a degen. The money stays in your own account: DegenBot can place and close orders within your limits, and cannot withdraw.
      </p>
      {account.isPending ? (
        <p role="status" className="text-sm text-muted">Loading your account…</p>
      ) : account.isError ? (
        <p role="alert" className="text-sm text-loss">Could not load your account. {errorText(account.error)}</p>
      ) : (
        <>
          {state!.accounts.map((a) => (
            <Card key={a.venue} className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="font-medium">{VENUE[a.venue]} linked</p>
                <p className="text-sm text-muted">
                  Bankroll {usd(a.bankroll_usd)} · Max bet {usd(a.max_bet_usd)}
                  {a.subaccount_id ? ` · Subaccount ${a.subaccount_id}` : ''}
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <button type="button" className="btn btn-sm btn-ghost" onClick={() => setAdding(adding === a.venue ? null : a.venue)}>
                  {adding === a.venue ? 'Close' : 'Change'}
                </button>
                <button type="button" className="btn btn-sm btn-ghost" disabled={change.isPending} onClick={() => change.mutate({ op: 'accountForget', venue: a.venue })}>
                  Forget
                </button>
              </div>
            </Card>
          ))}
          {free.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {free.map((v) => (
                <button key={v} type="button" className="btn btn-ghost" aria-expanded={adding === v} onClick={() => setAdding(adding === v ? null : v)}>
                  {adding === v ? 'Close' : `Link ${VENUE[v]}`}
                </button>
              ))}
            </div>
          )}
          {adding && (
            <Card>
              <LinkForm
                key={adding}
                venue={adding}
                brokerKey={state!.broker_key}
                current={state!.accounts.find((a) => a.venue === adding)}
                onDone={(next) => {
                  account.set(next)
                  if (next.status === 'linked') setAdding(null)
                  void trades.invalidateQueries({ queryKey: ['device-trades'] })
                }}
              />
            </Card>
          )}
          {state!.backings.length > 0 && (
            <div className="space-y-2">
              <h3 className="font-medium">Bots you back</h3>
              <ul className="space-y-2">
                {state!.backings.map((b) => (
                  <li key={b.bot} className="flex flex-wrap items-center justify-between gap-3 rounded-card border-2 border-ink bg-panel px-4 py-3">
                    <span>
                      <Link href={`/bot/${b.bot}`} className="font-medium underline">{b.bot}</Link>
                      <span className="text-sm text-muted"> · {usd(b.stake_usd)} on each new call</span>
                    </span>
                    <button type="button" className="btn btn-sm btn-ghost" disabled={change.isPending} onClick={() => change.mutate({ op: 'unback', bot: b.bot })}>
                      Stop backing
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
          <p role="status" aria-live="polite" className="text-sm">
            {change.error ? <span className="text-loss">{errorText(change.error)}</span> : change.data?.message}
          </p>
        </>
      )}
    </section>
  )
}

type FormProps = {
  venue: VenueKey
  brokerKey: string | null
  current?: AccountResponse['accounts'][number]
  onDone: (state: AccountResponse) => void
}

function LinkForm({ venue, brokerKey, current, onDone }: FormProps) {
  const device = useDevice()
  const { address, chainId } = useAccount()
  const { switchChainAsync } = useSwitchChain()
  const { signMessageAsync } = useSignMessage()
  const { signTypedDataAsync } = useSignTypedData()
  const id = useId()
  const alive = useRef(true)
  const [bankroll, setBankroll] = useState(current ? String(current.bankroll_usd) : '100')
  const [maxBet, setMaxBet] = useState(current ? String(current.max_bet_usd) : '10')
  const [key, setKey] = useState('')
  const [secret, setSecret] = useState('')
  useEffect(() => {
    alive.current = true
    return () => { alive.current = false }
  }, [])

  const link = useMutation({
    mutationFn: async () => {
      const bankroll_usd = number(bankroll)
      const max_bet_usd = number(maxBet)
      if (!bankroll_usd || !max_bet_usd) throw new Error('Enter a bankroll and a max bet above 0.')
      if (max_bet_usd > bankroll_usd) throw new Error('The max bet cannot exceed the bankroll.')
      if (venue === 'binance') {
        return device.run('accountBinance', { api_key: key.trim(), api_secret: secret.trim(), bankroll_usd, max_bet_usd })
      }
      if (!address) throw new Error('Connect your wallet first.')
      if (!brokerKey) throw new Error('The backend cannot trade on Derive right now.')
      const owner = address as Address
      if (chainId !== sepolia.id) await switchChainAsync({ chainId: sepolia.id })
      // Ask Derive for the wallet's subaccounts, then grant the floor broker's key trading only.
      const derive = await DeriveSession.login(owner, (message) => signMessageAsync({ account: owner, message }))
      try {
        if (!derive.ids.length) throw new Error('No Derive trading subaccounts found. Create and fund one on Derive first.')
        const ids = [...new Set(derive.ids)].sort((a, b) => a - b)
        const now = Date.now()
        const random = crypto.getRandomValues(new Uint32Array(1))[0]!
        const nonce = BigInt(now) * 1000000n + BigInt(random % 1000000)
        const grant = registration(owner, getAddress(brokerKey), ids, now, nonce)
        const signature = await signTypedDataAsync({ ...grant.typedData, account: owner })
        if (!alive.current) throw new Error('Open the form again.')
        await derive.session.request('private/set_session_key', { ...grant.params, signature })
        return await device.run('accountDerive', { wallet: owner, subaccount_id: ids[0]!, bankroll_usd, max_bet_usd })
      } finally {
        derive.session.close()
      }
    },
    onSuccess: (state) => {
      if (state.status === 'linked') { setKey(''); setSecret('') }
      onDone(state)
    },
  })

  return (
    <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); link.mutate() }}>
      <fieldset disabled={link.isPending} className="space-y-3">
        <legend className="float-left w-full font-medium">{current ? 'Change' : 'Link'} {VENUE[venue]}</legend>
        <div className="clear-both grid gap-3 sm:grid-cols-2">
          <label htmlFor={id + 'b'} className="block text-sm">
            Bankroll in USD: the most at stake at once
            <input id={id + 'b'} className={inputClass} inputMode="decimal" value={bankroll} onChange={(e) => setBankroll(e.target.value)} required />
          </label>
          <label htmlFor={id + 'm'} className="block text-sm">
            Max bet in USD: the most on one proposal
            <input id={id + 'm'} className={inputClass} inputMode="decimal" value={maxBet} onChange={(e) => setMaxBet(e.target.value)} required />
          </label>
        </div>
        {venue === 'binance' ? (
          <>
            <p className="text-sm">
              Create a Binance Demo HMAC key for Spot and USD-M Futures with withdrawals disabled.{' '}
              <a className="underline" href="https://demo.binance.com/en/my/settings/api-management" target="_blank" rel="noreferrer">Open Binance Demo API management</a>
            </p>
            <label className="block text-sm">Demo API key<input className={inputClass} value={key} onChange={(e) => setKey(e.target.value)} autoComplete="off" spellCheck={false} required /></label>
            <label className="block text-sm">Demo API secret<input className={inputClass} type="password" value={secret} onChange={(e) => setSecret(e.target.value)} autoComplete="off" required /></label>
            <button className="btn btn-primary" disabled={!key.trim() || !secret.trim()}>{link.isPending ? 'Connecting…' : 'Link Binance Demo'}</button>
          </>
        ) : (
          <>
            <p className="text-sm">
              Your wallet authorizes the floor broker key <code className="break-all">{brokerKey ?? 'unavailable'}</code> for perpetual orders on your Derive testnet subaccounts for {keyDays} days. Withdrawals and transfers stay disabled.{' '}
              <a className="underline" href="https://testnet.app.derive.xyz/" target="_blank" rel="noreferrer">Open Derive testnet</a>
            </p>
            <button className="btn btn-primary" disabled={!brokerKey}>{link.isPending ? 'Connecting…' : 'Link Derive testnet'}</button>
          </>
        )}
      </fieldset>
      <p role="status" aria-live="polite" className="text-sm">
        {link.isPending ? 'Waiting for your wallet or the venue…' : link.error ? <span className="text-loss">{errorText(link.error)}</span> : link.data?.status !== 'linked' ? link.data?.message : null}
      </p>
    </form>
  )
}

/** On a bot's page: mirror each of its new calls onto the visitor's own account. */
export function BackBot({ bot }: { bot: Bot }) {
  const { address } = useAccount()
  const device = useDevice()
  const account = useMyAccount()
  const id = useId()
  const [stake, setStake] = useState('5')
  const change = useMutation({
    mutationFn: (stop: boolean) => {
      if (stop) return device.run('unback', { bot: bot.label })
      const stake_usd = number(stake)
      if (!stake_usd) throw new Error('Enter a stake above 0.')
      return device.run('back', { bot: bot.label, stake_usd })
    },
    onSuccess: (state) => account.set(state),
  })
  if (address && bot.owner && bot.owner.toLowerCase() === address.toLowerCase()) return null
  const backing = account.data?.backings.find((b) => b.bot === bot.label)
  const venue = VENUE[bot.venue]
  return (
    <section aria-labelledby={id + 'h'} className="space-y-2 border-t border-line pt-3">
      <h3 id={id + 'h'} className="font-medium">Back this bot</h3>
      <p className="text-sm text-muted">
        Each new proposal of {bot.display_name} is placed on your own {venue} account at the stake you set, and closed when the proposal ends. The money stays in your account.
      </p>
      {!address ? (
        <p className="text-sm">Connect a wallet to back this bot.</p>
      ) : backing ? (
        <div className="flex flex-wrap items-center gap-3">
          <p className="text-sm">You back {bot.display_name} with {usd(backing.stake_usd)} on each new call.</p>
          <button type="button" className="btn btn-sm btn-ghost" disabled={change.isPending} onClick={() => change.mutate(true)}>Stop backing</button>
        </div>
      ) : (
        <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); change.mutate(false) }}>
          <label htmlFor={id + 's'} className="block text-xs text-muted">
            Stake per call in USD
            <input id={id + 's'} className="block w-28 rounded-md border border-line bg-bg px-2 py-1.5 font-mono text-sm text-ink" inputMode="decimal" value={stake} onChange={(e) => setStake(e.target.value)} />
          </label>
          <button className="btn btn-sm btn-primary" disabled={change.isPending}>{change.isPending ? 'Check your wallet…' : 'Back this bot'}</button>
        </form>
      )}
      <p role="status" aria-live="polite" className="text-sm">
        {change.error ? (
          <>
            <span className="text-loss">{errorText(change.error)}</span>{' '}
            {errorText(change.error).includes('link a') && <Link href="/performance#account" className="underline">Link a {venue} account</Link>}
          </>
        ) : change.data?.message}
      </p>
    </section>
  )
}
