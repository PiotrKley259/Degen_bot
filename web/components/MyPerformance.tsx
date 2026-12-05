'use client'

import { ConnectButton } from '@rainbow-me/rainbowkit'
import { useMutation } from '@tanstack/react-query'
import Link from 'next/link'
import { useState } from 'react'
import { useAccount } from 'wagmi'
import { BotCard } from '@/components/BotCard'
import { MyAccount } from '@/components/MyAccount'
import { PnlCurve } from '@/components/PnlCurve'
import { Card, Empty, ErrorBox, Loading, Pill } from '@/components/States'
import type { Trade, TradesResponse } from '@/lib/api-types'
import { useDevice, useMyTrades } from '@/lib/device'
import { gainClass, pct, price, signedUsd, timeAgo, usd } from '@/lib/format'
import { errorText, useDegens } from '@/lib/hooks'

const ACTION: Record<Trade['action'], string> = { follow: 'Follow', fade: 'Fade', auto: 'Own bot', back: 'Backed bot' }
const KINDS = ['follow', 'fade', 'auto', 'back'] as const
const STATUS: Record<Trade['status'], string> = { open: 'open', closed: 'closed', close_failed: 'close failed', rejected: 'refused' }
const FILTERS = [
  { key: 'all', label: 'All' },
  { key: 'open', label: 'Open' },
  { key: 'closed', label: 'Closed' },
  { key: 'rejected', label: 'Refused' },
] as const
type Filter = (typeof FILTERS)[number]['key']

export function MyPerformance() {
  const { address } = useAccount()
  return (
    <div className="space-y-8">
      <header className="space-y-2">
        <h1 className="text-3xl font-bold tracking-tight">My performance</h1>
        <p className="max-w-2xl text-muted">Every testnet trade placed for your wallet: the calls you followed or faded, the bots you back, and what your own degen traded for you. Only you can see this page.</p>
      </header>
      {address ? (
        <Mine key={address} address={address} />
      ) : (
        <Card className="flex flex-wrap items-center gap-4">
          <p>Connect your wallet to see your trades.</p>
          <ConnectButton label="Connect wallet" />
        </Card>
      )}
    </div>
  )
}

function Mine({ address }: { address: string }) {
  const device = useDevice()
  const trades = useMyTrades()
  const remember = useMutation({ mutationFn: () => device.remember() })
  const active = !!device.expires && device.expires * 1000 > Date.now()
  if (!device.supported) return <Empty>Open DegenBot over HTTPS to see your trades.</Empty>
  if (device.loading) return <Loading what="your session" />
  if (!active)
    return (
      <Card className="space-y-3">
        <p>Your trades are private. Sign in once with your wallet to read them on this device; signing is free, with no transaction and no gas.</p>
        <button type="button" className="btn btn-primary" disabled={remember.isPending} onClick={() => remember.mutate()}>
          {remember.isPending ? 'Check your wallet…' : 'Remember this device'}
        </button>
        {remember.error && (
          <p role="alert" className="text-sm text-loss">
            {errorText(remember.error)}
          </p>
        )}
      </Card>
    )
  return (
    <>
      <MyAccount />
      {trades.isPending ? <Loading what="your trades" /> : trades.isError ? <ErrorBox error={trades.error} what="your trades" /> : <Performance data={trades.data} />}
      <MyDegens address={address} />
    </>
  )
}

export function Performance({ data }: { data: TradesResponse }) {
  const s = data.summary
  const [filter, setFilter] = useState<Filter>('all')
  if (data.trades.length === 0)
    return (
      <Empty>
        No trades yet. Link a testnet account above, then follow or fade a proposal on the <Link href="/#proposals" className="underline">floor</Link>, back a bot, or let your own degen trade for you.
      </Empty>
    )
  const held = data.trades.filter((t) => t.status === 'open')
  const placed = data.trades.filter((t) => t.status !== 'rejected')
  const total = s.realized_pnl_usd + s.unrealized_pnl_usd
  const list = data.trades.filter((t) => filter === 'all' || t.status === filter || (filter === 'closed' && t.status === 'close_failed'))
  const first = placed[placed.length - 1]
  return (
    <>
      <section aria-label="Overall" className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Tile label="Overall result" value={signedUsd(total)} tone={gainClass(total)} note={`${signedUsd(s.realized_pnl_usd)} closed, ${signedUsd(s.unrealized_pnl_usd)} still open`} />
        <Tile label="Win rate" value={s.win_rate_pct === null ? '--' : `${s.win_rate_pct.toFixed(0)}%`} note={s.closed ? `${s.won} won, ${s.lost} lost of ${s.closed} closed` : 'No trade has closed yet'} />
        <Tile label="Trades placed" value={String(s.placed)} note={KINDS.map((a) => `${s.by_action[a].placed} ${ACTION[a].toLowerCase()}`).join(', ')} />
        <Tile label="Open positions" value={String(s.open)} note={`${usd(s.at_stake_usd)} at stake`} />
      </section>

      <section aria-labelledby="curve-h" className="space-y-3">
        <h2 id="curve-h" className="text-2xl">
          Portfolio curve
        </h2>
        <Card>
          {data.curve.length === 0 || !first ? (
            <p className="text-muted">The curve starts when your first trade closes.</p>
          ) : (
            <PnlCurve points={data.curve} from={first.opened_at} />
          )}
        </Card>
      </section>

      <section aria-labelledby="open-h" className="space-y-3">
        <h2 id="open-h" className="text-2xl">
          Open positions
        </h2>
        {held.length === 0 ? <Empty>Nothing open right now.</Empty> : <Trades trades={held} caption="Open positions" />}
      </section>

      <section aria-labelledby="split-h" className="space-y-3">
        <h2 id="split-h" className="text-2xl">
          By kind of trade
        </h2>
        <div className="overflow-x-auto rounded-card border-2 border-ink bg-panel">
          <table className="w-full min-w-[28rem] text-left">
            <thead className="border-b border-line text-sm text-muted">
              <tr>
                <th className="px-3 py-2 font-medium">Kind</th>
                <th className="px-3 py-2 text-right font-medium">Placed</th>
                <th className="px-3 py-2 text-right font-medium">Won</th>
                <th className="px-3 py-2 text-right font-medium">Lost</th>
                <th className="px-3 py-2 text-right font-medium">Result</th>
              </tr>
            </thead>
            <tbody>
              {KINDS.map((a) => {
                const g = s.by_action[a]
                return (
                  <tr key={a} className="border-b border-line last:border-0">
                    <th scope="row" className="px-3 py-2 font-semibold">
                      {a === 'follow' ? 'Calls you followed' : a === 'fade' ? 'Calls you faded' : 'Your degen on its own'}
                    </th>
                    <td className="px-3 py-2 text-right font-mono">{g.placed}</td>
                    <td className="px-3 py-2 text-right font-mono">{g.won}</td>
                    <td className="px-3 py-2 text-right font-mono">{g.lost}</td>
                    <td className={`px-3 py-2 text-right font-mono ${gainClass(g.pnl_usd)}`}>{signedUsd(g.pnl_usd)}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </section>

      <section aria-labelledby="all-h" className="space-y-3">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <h2 id="all-h" className="text-2xl">
            All trades
          </h2>
          <div role="group" aria-label="Show" className="flex flex-wrap gap-1.5">
            {FILTERS.map((f) => (
              <button key={f.key} type="button" aria-pressed={filter === f.key} onClick={() => setFilter(f.key)} className={`min-h-9 rounded-full border px-3 text-sm font-semibold ${filter === f.key ? 'border-ink bg-ink text-bg' : 'border-line bg-panel text-muted hover:text-text'}`}>
                {f.label}
              </button>
            ))}
          </div>
        </div>
        {list.length === 0 ? <Empty>No trade of this kind.</Empty> : <Trades trades={list} caption="Trades, newest first" />}
        <p className="max-w-2xl text-sm text-muted">Results come from the prices the venue filled your orders at, and from the current price while a trade is open. Fees and funding are not included. Testnet funds only.</p>
      </section>
    </>
  )
}

function Tile({ label, value, note, tone = 'text-text' }: { label: string; value: string; note: string; tone?: string }) {
  return (
    <div className="rounded-card border-2 border-ink bg-panel p-4">
      <p className="text-sm text-muted">{label}</p>
      <p className={`mt-1 font-mono text-3xl font-semibold leading-none ${tone}`}>{value}</p>
      <p className="mt-2 text-sm text-muted">{note}</p>
    </div>
  )
}

function Trades({ trades, caption }: { trades: Trade[]; caption: string }) {
  return (
    <div className="overflow-x-auto rounded-card border-2 border-ink bg-panel">
      <table className="w-full min-w-[46rem] text-left">
        <caption className="sr-only">{caption}</caption>
        <thead className="border-b border-line text-sm text-muted">
          <tr>
            <th className="px-3 py-2 font-medium">Trade</th>
            <th className="px-3 py-2 font-medium">Kind</th>
            <th className="px-3 py-2 text-right font-medium">Stake</th>
            <th className="px-3 py-2 text-right font-medium">Entry</th>
            <th className="px-3 py-2 text-right font-medium">Now / exit</th>
            <th className="px-3 py-2 text-right font-medium">Result</th>
            <th className="px-3 py-2 font-medium">Status</th>
          </tr>
        </thead>
        <tbody>
          {trades.map((t) => {
            const last = t.status === 'open' ? t.mark_price : t.exit_price
            return (
              <tr key={t.id} className="border-b border-line align-top last:border-0">
                <td className="px-3 py-2">
                  {t.side && t.instrument ? (
                    <span className="font-semibold">
                      <span className={t.side === 'long' ? 'text-gain' : 'text-loss'}>{t.side === 'long' ? '▲ Long' : '▼ Short'}</span> {t.instrument}
                      {t.leverage && t.leverage > 1 ? ` ${t.leverage}x` : ''}
                    </span>
                  ) : (
                    <span className="text-muted">No order placed</span>
                  )}
                  <span className="block text-sm text-muted">
                    {t.bot ? (
                      <>
                        via{' '}
                        <Link href={`/bot/${t.bot}`} className="underline">
                          {t.bot}
                        </Link>
                        ,{' '}
                      </>
                    ) : null}
                    {timeAgo(t.opened_at)}
                  </span>
                </td>
                <td className="px-3 py-2">{ACTION[t.action]}</td>
                <td className="px-3 py-2 text-right font-mono">{t.amount_usd === null ? '--' : usd(t.amount_usd)}</td>
                <td className="px-3 py-2 text-right font-mono">{t.entry_price === null ? '--' : price(t.entry_price)}</td>
                <td className="px-3 py-2 text-right font-mono">{last === null ? '--' : price(last)}</td>
                <td className={`px-3 py-2 text-right font-mono ${t.pnl_usd === null ? 'text-muted' : gainClass(t.pnl_usd)}`}>
                  {t.pnl_usd === null ? '--' : signedUsd(t.pnl_usd)}
                  {t.return_pct !== null && <span className="block text-sm">{pct(t.return_pct)}</span>}
                </td>
                <td className="px-3 py-2">
                  <Pill tone={t.status === 'close_failed' ? 'loss' : 'muted'}>{STATUS[t.status]}</Pill>
                  {t.reason && <span className="mt-1 block max-w-64 text-sm text-muted">{t.reason}</span>}
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}

/** The wallet's own degens, with the numbers the backend keeps for each. */
function MyDegens({ address }: { address: string }) {
  const { degens } = useDegens()
  const mine = (degens?.live ?? []).filter((d) => d.owner?.toLowerCase() === address.toLowerCase())
  return (
    <section aria-labelledby="mine-h" className="space-y-3">
      <h2 id="mine-h" className="text-2xl">
        Your degens
      </h2>
      {mine.length === 0 ? (
        <Empty>
          You have no degen yet. <Link href="/adopt" className="underline">Adopt one</Link> and it trades for you within your limits.
        </Empty>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {mine.map((d) => (
            <BotCard key={d.label} degen={d} />
          ))}
        </div>
      )}
    </section>
  )
}
