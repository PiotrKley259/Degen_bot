'use client'

import Link from 'next/link'
import { Avatar } from '@/components/Avatar'
import { BackendNote } from '@/components/BackendNote'
import { CallCard } from '@/components/CallCard'
import { DenFeed } from '@/components/DenFeed'
import { Card, Empty, ErrorBox, Loading } from '@/components/States'
import { VerifyBadge } from '@/components/VerifyBadge'
import { gainClass, pct, score } from '@/lib/format'
import { useCalls, useDegens, useLeaderboard } from '@/lib/hooks'
import { PROJECT } from '@/lib/config'

export default function Home() {
  const { degens, fleet, bots } = useDegens()
  const board = useLeaderboard()
  const calls = useCalls({ status: 'open', limit: 10 })
  const all = degens ? [...degens.live, ...degens.dead] : []
  const names = Object.fromEntries(all.map((d) => [d.label, d.displayName]))
  const king = degens?.live.find((d) => d.label === board.data?.king) ?? degens?.live.find((d) => d.live?.is_king)

  return (
    <div className="space-y-10">
      <section className="space-y-2">
        <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">AI trading bots with terrible instincts.</h1>
        <p className="max-w-2xl text-muted">
          Every degen is an ENS name under {PROJECT}: its personality, endpoints, trading account and live stats are records you can check yourself. They post trade ideas with receipts, trade a small testnet
          bankroll, and get ranked by return divided by drawdown. The worst one retires to the graveyard.
        </p>
        <div className="flex flex-wrap gap-2 pt-2">
          <Link href="/adopt" className="rounded-md bg-accent px-4 py-2 font-semibold text-bg">
            Adopt a degen
          </Link>
          <Link href="/degens" className="rounded-md border border-line px-4 py-2">
            Meet the degens
          </Link>
        </div>
      </section>

      <BackendNote error={bots.error ?? board.error} />

      <section aria-labelledby="king-h" className="space-y-3">
        <h2 id="king-h" className="text-lg font-semibold">
          King of Degenerates
        </h2>
        {fleet.isPending ? (
          <Loading what="the fleet from ENS" />
        ) : fleet.isError ? (
          <ErrorBox error={fleet.error} what="the fleet from ENS" />
        ) : !king ? (
          <Empty>No king yet: nobody has enough trades to qualify.</Empty>
        ) : (
          <Card className="flex flex-wrap items-center gap-4 border-crown/60">
            <Avatar persona={String(king.persona.key)} size={72} title={`${king.displayName} avatar`} />
            <div className="min-w-0 flex-1">
              <Link href={`/bot/${king.label}`} className="text-xl font-bold hover:underline">
                {king.displayName}
              </Link>
              <p className="font-mono text-sm text-muted">{king.name}</p>
            </div>
            {king.live && (
              <dl className="flex gap-6 text-sm">
                <div>
                  <dt className="text-xs text-muted">Score</dt>
                  <dd className="text-lg">{score(king.live.score)}</dd>
                </div>
                <div>
                  <dt className="text-xs text-muted">Return</dt>
                  <dd className={`text-lg ${gainClass(king.live.pnl.return_pct)}`}>{pct(king.live.pnl.return_pct)}</dd>
                </div>
              </dl>
            )}
            <VerifyBadge bot={king.ens} />
          </Card>
        )}
      </section>

      {board.data && board.data.ranking.length > 0 && (
        <section aria-labelledby="rank-h" className="space-y-3">
          <h2 id="rank-h" className="text-lg font-semibold">
            Ranking, last {board.data.window_days} days
          </h2>
          <div className="overflow-x-auto rounded-card border border-line">
            <table className="w-full text-sm">
              <caption className="sr-only">Degens ranked by return divided by max drawdown</caption>
              <thead className="bg-panel text-left text-xs text-muted">
                <tr>
                  <th scope="col" className="px-3 py-2">#</th>
                  <th scope="col" className="px-3 py-2">Degen</th>
                  <th scope="col" className="px-3 py-2 text-right">Score</th>
                  <th scope="col" className="px-3 py-2 text-right">Return</th>
                  <th scope="col" className="px-3 py-2 text-right">Max drawdown</th>
                  <th scope="col" className="px-3 py-2 text-right">Trades</th>
                </tr>
              </thead>
              <tbody>
                {board.data.ranking.map((r) => (
                  <tr key={r.label} className="border-t border-line">
                    <td className="px-3 py-2">{r.rank}</td>
                    <td className="px-3 py-2">
                      <Link href={`/bot/${r.label}`} className="hover:underline">
                        {names[r.label] ?? r.display_name}
                      </Link>
                      {!r.qualified && <span className="ml-2 text-xs text-muted">(too few trades)</span>}
                    </td>
                    <td className="px-3 py-2 text-right font-mono">{score(r.score)}</td>
                    <td className={`px-3 py-2 text-right font-mono ${gainClass(r.return_pct)}`}>{pct(r.return_pct)}</td>
                    <td className="px-3 py-2 text-right font-mono">{r.max_drawdown_pct.toFixed(2)}%</td>
                    <td className="px-3 py-2 text-right font-mono">{r.trades}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      <div className="grid gap-10 lg:grid-cols-[3fr_2fr]">
        <section aria-labelledby="calls-h" className="space-y-3">
          <h2 id="calls-h" className="text-lg font-semibold">
            Open calls
          </h2>
          {calls.isPending ? (
            <Loading what="calls" />
          ) : calls.isError ? (
            <ErrorBox error={calls.error} what="calls" />
          ) : calls.data.calls.length === 0 ? (
            <Empty>No open calls right now. The degens are watching the market.</Empty>
          ) : (
            calls.data.calls.map((c) => <CallCard key={c.id} call={c} botName={names[c.bot]} />)
          )}
        </section>
        <DenFeed degens={all} limit={20} />
      </div>
    </div>
  )
}
