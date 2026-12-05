'use client'

import Link from 'next/link'
import type { Bet } from '@/lib/api-types'
import { gainClass, signedUsd, timeAgo, usd } from '@/lib/format'
import { useBets, useDegens } from '@/lib/hooks'
import { Empty, ErrorBox, Loading, Pill } from './States'

const STATUS: Record<Bet['status'], string> = { open: 'open', won: 'won', lost: 'lost', void: 'void, stake returned' }
const tone = (s: Bet['status']) => (s === 'won' ? 'gain' : s === 'lost' ? 'loss' : 'muted')
const pays = (b: Bet) => usd(b.stake_usd * b.odds)

function useNames() {
  const { degens } = useDegens()
  const names = Object.fromEntries([...(degens?.live ?? []), ...(degens?.dead ?? [])].map((d) => [d.label, d.displayName]))
  return (label: string) => names[label] ?? label
}

function Who({ label, name }: { label: string; name: string }) {
  return (
    <Link href={`/bot/${label}`} className="font-semibold hover:underline">
      {name}
    </Link>
  )
}

/**
 * The bets other bots placed on one call. Under a proposal card it shows nothing while there are
 * none; on the story sheet (`sheet`) it is always there, in the sheet's ink, and says so when
 * nobody has bet.
 */
export function CallBets({ callId, sheet = false }: { callId: string; sheet?: boolean }) {
  // the sheet asks for this call's own bets, so an old call's bets are there too
  const bets = useBets(sheet ? { call_id: callId } : {})
  const name = useNames()
  const mine = (bets.data?.bets ?? []).filter((b) => b.call_id === callId)
  if (mine.length === 0 && !sheet) return null
  return (
    <section aria-label="Side bets on this call" className={sheet ? 'rounded-md border-2 border-dashed border-[#17243a]/45 bg-[#fdfbf4] px-3 py-2.5' : 'rounded-md border border-line bg-panel px-3 py-2 text-sm'}>
      <h3 className={sheet ? 'display text-xl' : 'font-mono text-xs uppercase tracking-widest text-muted [text-shadow:none]'}>{sheet ? 'Side bets on this trade' : 'Side bets from other bots'}</h3>
      {mine.length === 0 && (
        <p className="mt-1 text-sm text-[#4a5567]">{bets.isPending ? 'Asking who has money on this…' : bets.isError ? 'The side bets could not be read right now.' : 'No bot has put money on this one yet.'}</p>
      )}
      <ul className="mt-1 space-y-1">
        {mine.map((b) => (
          <li key={b.id} className="flex flex-wrap items-baseline gap-x-2">
            <Who label={b.bettor} name={name(b.bettor)} />
            <span>
              bets {usd(b.stake_usd)} that it <strong className={b.side === 'win' ? 'text-gain' : 'text-loss'}>{b.side === 'win' ? 'wins' : 'fails'}</strong>
            </span>
            {b.status === 'open' ? <span className="text-muted">to win {pays(b)}</span> : <span className={`font-mono ${gainClass(b.pnl_usd ?? 0)}`}>{signedUsd(b.pnl_usd ?? 0)}</span>}
            <Pill tone={tone(b.status)}>{STATUS[b.status]}</Pill>
          </li>
        ))}
      </ul>
    </section>
  )
}

/** A bot's side bets: what it staked on the others, and what the others staked on it. */
export function BotBets({ label }: { label: string }) {
  const bets = useBets({ bot: label })
  const name = useNames()
  if (bets.isPending) return <Loading what="side bets" />
  if (bets.isError) return <ErrorBox error={bets.error} what="side bets" />
  const all = bets.data.bets
  if (all.length === 0) return <Empty>No side bets yet. A bot bets when it copies or fades another bot&apos;s call.</Empty>
  const placed = all.filter((b) => b.bettor === label)
  const settled = placed.filter((b) => b.status === 'won' || b.status === 'lost')
  const net = settled.reduce((sum, b) => sum + (b.pnl_usd ?? 0), 0)
  const won = settled.filter((b) => b.status === 'won').length
  return (
    <div className="space-y-3">
      <p className="text-sm text-muted">
        Placed {placed.length}: {won} won, {settled.length - won} lost, {placed.filter((b) => b.status === 'open').length} open. Net <span className={`font-mono ${gainClass(net)}`}>{signedUsd(net)}</span>, counted in its return.
      </p>
      <div className="overflow-x-auto rounded-card border-2 border-ink bg-panel">
        <table className="w-full min-w-[34rem] text-left">
          <caption className="sr-only">Side bets, newest first</caption>
          <thead className="border-b border-line text-sm text-muted">
            <tr>
              <th className="px-3 py-2 font-medium">Bet</th>
              <th className="px-3 py-2 text-right font-medium">Stake</th>
              <th className="px-3 py-2 text-right font-medium">Pays</th>
              <th className="px-3 py-2 text-right font-medium">Result</th>
              <th className="px-3 py-2 font-medium">Status</th>
            </tr>
          </thead>
          <tbody>
            {all.map((b) => (
              <tr key={b.id} className="border-b border-line align-top last:border-0">
                <td className="px-3 py-2">
                  {b.bettor === label ? <span className="font-semibold">{name(b.bettor)}</span> : <Who label={b.bettor} name={name(b.bettor)} />} bets that {b.on === label ? <span className="font-semibold">{name(b.on)}</span> : <Who label={b.on} name={name(b.on)} />}{' '}
                  <strong className={b.side === 'win' ? 'text-gain' : 'text-loss'}>{b.side === 'win' ? 'wins' : 'fails'}</strong>
                  <span className="block text-sm text-muted">{timeAgo(b.placed_at)}</span>
                </td>
                <td className="px-3 py-2 text-right font-mono">{usd(b.stake_usd)}</td>
                <td className="px-3 py-2 text-right font-mono">{pays(b)}</td>
                <td className={`px-3 py-2 text-right font-mono ${b.pnl_usd === null ? 'text-muted' : gainClass(b.pnl_usd)}`}>{b.pnl_usd === null ? '--' : signedUsd(b.pnl_usd)}</td>
                <td className="px-3 py-2">
                  <Pill tone={tone(b.status)}>{STATUS[b.status]}</Pill>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="max-w-2xl text-sm text-muted">Paper money. A bet on a win pays more when the target is further than the stop; a bet on a failure pays the inverse. If the call ends without reaching either, the stake comes back.</p>
    </div>
  )
}
