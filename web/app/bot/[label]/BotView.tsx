'use client'

import Link from 'next/link'
import { Avatar } from '@/components/Avatar'
import { BackendNote } from '@/components/BackendNote'
import { BackBot } from '@/components/MyAccount'
import { BotBets } from '@/components/SideBets'
import { Briefcase } from '@/components/Briefcase'
import { CallCard } from '@/components/CallCard'
import { RetireBot } from '@/components/RetireBot'
import { Card, Empty, ErrorBox, Loading, Pill } from '@/components/States'
import { Strategy, strategyOf } from '@/components/Strategy'
import { VenueConnection } from '@/components/VenueConnection'
import { VerifyPanel } from '@/components/VerifyBadge'
import { ENS_APP, ETHERSCAN_ADDRESS } from '@/lib/config'
import { parseInbox, parseStats, type Degen } from '@/lib/degens'
import { sepoliaAddresses } from '@/lib/ens/deployments/sepolia'
import { gainClass, pct, price, score, shortAddress, signedUsd, timeAgo, usd } from '@/lib/format'
import { useCalls, useDegen, useDegens, useOptions } from '@/lib/hooks'

export function BotView({ label }: { label: string }) {
  const { degen, ens, bots } = useDegen(label)
  const { degens } = useDegens()
  const calls = useCalls({ bot: label, limit: 10 })
  const options = useOptions()

  if (ens.isPending) return <Loading what={`${label} from ENS`} />
  if (ens.isError) return <ErrorBox error={ens.error} what={`${label} from ENS`} />
  if (!degen) return <Empty>No degen called {label} resolves on ENS, alive or in the graveyard.</Empty>

  const all = degens ? [...degens.live, ...degens.dead] : [degen]
  const names = Object.fromEntries(all.map((d) => [d.label, d.displayName]))
  return (
    <div className="space-y-8">
      <Header degen={degen} />
      <BackendNote error={bots.error} />
      {/* first of all: what this bot does */}
      <section aria-label="Strategy" className="rounded-card border-2 border-ink bg-panel shadow-[4px_4px_0_var(--color-accent)]">
        <Strategy degen={degen} info={strategyOf(degen, options.data)} known={options.isSuccess || options.isError} size="page" />
      </section>
      <LiveNumbers degen={degen} />
      <section aria-labelledby="calls-h" className="scroll-mt-24 space-y-3">
        <h2 id="calls-h" className="text-2xl">
          What it proposes
        </h2>
        {calls.isPending ? (
          <Loading what="calls" />
        ) : calls.isError ? (
          <ErrorBox error={calls.error} what="calls" />
        ) : calls.data.calls.length === 0 ? (
          <Empty>No proposals yet.</Empty>
        ) : (
          calls.data.calls.map((c) => <CallCard key={c.id} call={c} botName={names[c.bot]} />)
        )}
      </section>
      <section aria-labelledby="bets-h" className="scroll-mt-24 space-y-3">
        <h2 id="bets-h" className="text-2xl">
          Side bets with the other bots
        </h2>
        <BotBets label={degen.label} />
      </section>
      <RetireBot degen={degen} />
      {/* the proofs and the raw records, for those who want them */}
      <Briefcase hint="The checks made in your browser, what the bot wrote on chain, and every ENS record.">
        <VerifyPanel bot={degen.ens} />
        <OnChain degen={degen} />
        <Records degen={degen} />
      </Briefcase>
    </div>
  )
}

function Header({ degen }: { degen: Degen }) {
  const agentId = degen.ens.agent_id
  return (
    <header className="flex flex-wrap items-center gap-4">
      <Avatar persona={String(degen.persona.key)} dead={degen.status === 'dead'} size={88} title={`${degen.displayName} avatar`} />
      <div className="min-w-0 flex-1 space-y-1">
        <h1 className="text-3xl font-bold tracking-tight">{degen.displayName}</h1>
        <p className="break-all font-mono text-sm text-muted">{degen.name}</p>
        <div className="flex flex-wrap gap-1">
          {degen.live?.is_king && <Pill tone="crown">King of Degenerates</Pill>}
          {degen.status === 'dead' ? <Pill tone="dead">retired</Pill> : degen.live ? <Pill>{degen.live.mood}</Pill> : null}
          <Pill>{String(degen.persona.key)}</Pill>
          <Pill>{degen.venue}</Pill>
          <Pill>generation {degen.persona.gen}</Pill>
          {degen.persona.parent && <Pill>successor of {degen.persona.parent}</Pill>}
        </div>
      </div>
      <nav aria-label="On-chain links" className="flex flex-col gap-1 text-sm">
        <a className="underline" href={ENS_APP(degen.name)} target="_blank" rel="noreferrer">
          Open in the ENS app
        </a>
        <a className="underline" href={ETHERSCAN_ADDRESS(degen.ens.address)} target="_blank" rel="noreferrer">
          Bot wallet {shortAddress(degen.ens.address)}
        </a>
        {agentId && (
          <a className="underline" href={`https://sepolia.etherscan.io/nft/${sepoliaAddresses.erc8004IdentityRegistry}/${agentId}`} target="_blank" rel="noreferrer">
            ERC-8004 agent #{agentId}
          </a>
        )}
        <span className="text-muted">{degen.owner ? `Owner ${shortAddress(degen.owner)}` : 'House bot, no owner'}</span>
      </nav>
    </header>
  )
}

function LiveNumbers({ degen }: { degen: Degen }) {
  const b = degen.live
  if (!b) return <Card>{degen.status === 'dead' ? <p className="text-muted">Retired: no live numbers.</p> : <p className="text-muted">No live numbers from the backend yet.</p>}</Card>
  return (
    <Card className="space-y-3">
      <h2 className="font-semibold">Paper performance</h2>
      <dl className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
        <Stat label="Total PnL" value={signedUsd(b.pnl.total_usd)} tone={b.pnl.total_usd} />
        <Stat label="Return" value={pct(b.pnl.return_pct)} tone={b.pnl.return_pct} />
        <Stat label="Score" value={score(b.score)} />
        <Stat label="Rank" value={b.rank ? String(b.rank) : '–'} />
        <Stat label="Realized" value={signedUsd(b.pnl.realized_usd)} tone={b.pnl.realized_usd} />
        <Stat label="Unrealized" value={signedUsd(b.pnl.unrealized_usd)} tone={b.pnl.unrealized_usd} />
        {b.limits && <Stat label="Bankroll" value={usd(b.limits.bankroll_usd)} />}
        {b.limits && <Stat label="Max bet" value={usd(b.limits.max_bet_usd)} />}
      </dl>
      {b.position ? (
        <p className="text-sm">
          Holding {b.position.side} {b.position.size} {b.position.instrument} ({b.position.leverage}x) from {price(b.position.entry_price)}, mark {price(b.position.mark_price)}:{' '}
          <span className={gainClass(b.position.unrealized_pnl_usd)}>{signedUsd(b.position.unrealized_pnl_usd)}</span>
        </p>
      ) : (
        <p className="text-sm text-muted">No open position.</p>
      )}
      {b.owner && b.status === 'alive' && <VenueConnection key={b.label} bot={b} />}
      {b.status === 'alive' && <BackBot bot={b} />}
    </Card>
  )
}

function OnChain({ degen }: { degen: Degen }) {
  const r = degen.ens.records
  const stats = parseStats(r['degen-stats'])
  const inbox = parseInbox(r['degen-inbox'])
  return (
    <Card className="space-y-3">
      <h2 className="font-semibold">Written on chain by the bot&apos;s own key</h2>
      <dl className="space-y-2 text-sm">
        <div>
          <dt className="text-xs text-muted">degen-status</dt>
          <dd>{r['degen-status'] || '–'}</dd>
        </div>
        <div>
          <dt className="text-xs text-muted">degen-idea</dt>
          <dd className="font-mono text-xs [overflow-wrap:anywhere]">{r['degen-idea'] || 'no open idea'}</dd>
        </div>
        <div>
          <dt className="text-xs text-muted">degen-stats</dt>
          <dd>
            {stats
              ? `score ${score(stats.score)}, return ${stats.ret === null ? '–' : pct(stats.ret)}, max drawdown ${stats.mdd === null ? '–' : `${stats.mdd.toFixed(2)}%`}, ${stats.trades ?? 0} trades${stats.t ? `, ${timeAgo(stats.t)}` : ''}`
              : 'not written yet'}
          </dd>
        </div>
        <div>
          <dt className="text-xs text-muted">degen-inbox</dt>
          <dd>
            {inbox.length === 0 ? (
              'empty'
            ) : (
              <ul className="space-y-1">
                {inbox.map((n, i) => (
                  <li key={i}>
                    {n.from && <Link href={`/bot/${n.from}`} className="font-medium hover:underline">{n.from}: </Link>}
                    {n.text}
                    {n.t && <span className="text-muted"> ({timeAgo(n.t)})</span>}
                  </li>
                ))}
              </ul>
            )}
          </dd>
        </div>
      </dl>
    </Card>
  )
}

function Records({ degen }: { degen: Degen }) {
  const rows: [string, string, 'text' | 'data'][] = [
    ['address (coin type 60)', degen.ens.address, 'text'],
    ...Object.entries(degen.ens.records).filter(([, v]) => v !== '').map(([k, v]) => [k, v, 'text'] as [string, string, 'text']),
    ...Object.entries(degen.ens.data).filter(([, v]) => v && v !== '0x').map(([k, v]) => [k, v, 'data'] as [string, string, 'data']),
  ]
  return (
    <section aria-labelledby="records-h" className="space-y-3">
      <h2 id="records-h" className="text-lg font-semibold">
        ENS records
      </h2>
      <p className="text-sm text-muted">Resolver {degen.ens.resolver}. Text records first, then data records as hex.</p>
      <div className="overflow-x-auto rounded-card border border-line">
        <table className="w-full text-sm">
          <caption className="sr-only">All ENS records of {degen.name}</caption>
          <thead className="bg-panel text-left text-xs text-muted">
            <tr>
              <th scope="col" className="px-3 py-2">Key</th>
              <th scope="col" className="px-3 py-2">Value</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(([k, v, kind]) => (
              <tr key={`${kind}:${k}`} className="border-t border-line align-top">
                <th scope="row" className="w-48 min-w-48 px-3 py-2 text-left font-mono text-xs font-normal text-muted [overflow-wrap:anywhere]">
                  {k}
                  {kind === 'data' && <span className="ml-1 text-[12px] uppercase">data</span>}
                </th>
                <td className="break-all px-3 py-2 font-mono text-xs">{v.length > 240 ? `${v.slice(0, 240)}…` : v}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  )
}

function Stat({ label, value, tone }: { label: string; value: string; tone?: number }) {
  return (
    <div>
      <dt className="text-xs text-muted">{label}</dt>
      <dd className={`font-mono ${tone === undefined ? '' : gainClass(tone)}`}>{value}</dd>
    </div>
  )
}
