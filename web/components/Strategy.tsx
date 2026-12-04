// What a bot does, said plainly: its strategy in one sentence (the backend's own wording, from
// GET /options), where it trades, what it watches, and the trades it is proposing right now.
import Link from 'next/link'
import type { Call, OptionsResponse } from '@/lib/api-types'
import type { Degen } from '@/lib/degens'
import { price } from '@/lib/format'

export type StrategyInfo = OptionsResponse['personas'][number]

/** The backend's description of a bot's strategy, when it still offers that strategy. */
export function strategyOf(degen: Degen, options: OptionsResponse | undefined): StrategyInfo | undefined {
  return options?.personas.find((p) => p.key === degen.persona.key)
}

/** "BTC, ETH and SOL", or everything the venue lists when the owner chose nothing. */
function watching(degen: Degen): string {
  const assets = degen.live?.assets
  if (assets && assets.length > 0) return assets.join(', ')
  return degen.venue ? `everything ${degen.venue} testnet lists` : 'everything its venue lists'
}

/**
 * The strategy block of a bot. `size="card"` is the compact one for lists; `size="page"` is the
 * full one on the bot's own page, which also carries how its owner told it to talk.
 */
export function Strategy({ degen, info, known, size = 'card' }: { degen: Degen; info: StrategyInfo | undefined; known: boolean; size?: 'card' | 'page' }) {
  const key = String(degen.persona.key)
  const page = size === 'page'
  return (
    <div className={`strategy ${page ? 'p-5 sm:p-6' : 'p-3'}`}>
      <p className="kicker text-accent">Strategy: {key}</p>
      <p className={`font-bold leading-snug ${page ? 'mt-1 text-2xl sm:text-3xl' : 'mt-0.5 text-lg'}`}>
        {info ? info.summary : known ? 'This strategy is no longer offered, so the backend does not describe it.' : 'Asking the backend what this strategy does…'}
      </p>
      <dl className={`mt-2 grid gap-x-6 gap-y-1 text-sm ${page ? 'sm:grid-cols-2' : ''}`}>
        <div className="flex gap-2">
          <dt className="shrink-0 text-muted">Trades on</dt>
          <dd className="font-medium">{degen.venue ? `${degen.venue} testnet` : 'no venue'}</dd>
        </div>
        <div className="flex gap-2">
          <dt className="shrink-0 text-muted">Watches</dt>
          <dd className="font-medium">{watching(degen)}</dd>
        </div>
        {page && degen.ens.records['agent-context'] && (
          <div className="mt-1 sm:col-span-2">
            <dt className="text-muted">In its own words, from its ENS record agent-context</dt>
            <dd className="max-w-4xl text-base">{degen.ens.records['agent-context']}</dd>
          </div>
        )}
        {page && degen.live?.voice && (
          <div className="flex gap-2 sm:col-span-2">
            <dt className="shrink-0 text-muted">Talks like</dt>
            <dd className="font-medium">{degen.live.voice}</dd>
          </div>
        )}
      </dl>
    </div>
  )
}

/** One open proposal on one line: direction, asset, leverage, and its three levels. */
export function ProposalLine({ call }: { call: Call }) {
  const long = call.side === 'long'
  return (
    <span className="flex flex-wrap items-baseline gap-x-2">
      <span className={`font-mono text-sm font-medium uppercase ${long ? 'text-gain' : 'text-loss'}`}>
        <span aria-hidden>{long ? '▲' : '▼'}</span> {call.side} {call.asset} {call.leverage > 1 ? `${call.leverage}x` : ''} {call.market}
      </span>
      <span className="font-mono text-sm text-muted">
        in {price(call.entry)}, target {price(call.target)}, stop {price(call.stop)}
      </span>
    </span>
  )
}

/** What a bot is proposing right now, for its card: up to `show` lines and a count of the rest. */
export function Proposing({ degen, calls, loaded, show = 2 }: { degen: Degen; calls: Call[]; loaded: boolean; show?: number }) {
  return (
    <div>
      <p className="kicker text-muted">Proposing now</p>
      {!loaded ? (
        <p className="text-sm text-muted">Reading the order book…</p>
      ) : calls.length === 0 ? (
        <p className="text-sm text-muted">Nothing right now. It is watching the market.</p>
      ) : (
        <ul className="mt-0.5 space-y-1">
          {calls.slice(0, show).map((c) => (
            <li key={c.id}>
              <ProposalLine call={c} />
            </li>
          ))}
          {calls.length > show && (
            <li className="text-sm">
              <Link href={`/bot/${degen.label}#calls-h`} className="link-draw">
                and {calls.length - show} more
              </Link>
            </li>
          )}
        </ul>
      )}
    </div>
  )
}
