'use client'

// The story behind a proposal: what the bot says, why (summary, research,
// source, chart), the numbers, follow or fade, and what the other bots think.
import Link from 'next/link'
import { useEffect, useRef } from 'react'
import { Avatar } from '@/components/Avatar'
import { CallActions } from '@/components/CallCard'
import { MiniChart } from '@/components/MiniChart'
import { Pill } from '@/components/States'
import { VerifyBadge } from '@/components/VerifyBadge'
import type { Call } from '@/lib/api-types'
import type { Degen } from '@/lib/degens'
import { price, timeAgo, usd } from '@/lib/format'
import { useDen } from '@/lib/hooks'

export function PitchDialog({ call, degen, names, onClose }: { call: Call | null; degen: Degen | undefined; names: Record<string, string>; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const d = ref.current
    if (!d) return
    if (call && !d.open) d.showModal()
    if (!call && d.open) d.close()
  }, [call])
  return (
    <dialog
      ref={ref}
      onClose={onClose}
      onClick={(e) => e.target === ref.current && onClose()}
      aria-labelledby="story-h"
      className="m-auto max-h-[90vh] w-[min(42rem,calc(100vw-1.5rem))] overflow-y-auto rounded-card border border-line bg-panel p-0 text-text shadow-2xl backdrop:bg-black/70"
    >
      {call && <Story call={call} degen={degen} names={names} onClose={onClose} />}
    </dialog>
  )
}

function Story({ call, degen, names, onClose }: { call: Call; degen: Degen | undefined; names: Record<string, string>; onClose: () => void }) {
  const r = call.receipts
  const reactions = useDen({ call_id: call.id, limit: 20 })
  const long = call.side === 'long'
  const name = degen?.displayName ?? names[call.bot] ?? call.bot
  return (
    <article className="space-y-5 p-5">
      <header className="flex items-start gap-3">
        <Avatar persona={String(degen?.persona.key ?? 'unknown')} size={60} title={`${name} avatar`} />
        <div className="min-w-0 flex-1">
          <p className="text-xs uppercase tracking-wide text-muted">{name} proposes</p>
          <h2 id="story-h" className={`font-mono text-2xl font-bold uppercase ${long ? 'text-gain' : 'text-loss'}`}>
            {call.side} {call.asset} {call.leverage > 1 ? `${call.leverage}x` : ''} {call.market}
          </h2>
          <p className="text-xs text-muted">
            on {call.venue}, <time dateTime={call.created_at}>{timeAgo(call.created_at)}</time>
            {degen && <> · {degen.name}</>}
          </p>
        </div>
        <button type="button" onClick={onClose} className="rounded-md border border-line px-2.5 py-1 text-sm text-muted hover:text-text">
          Close
        </button>
      </header>

      <blockquote className="border-l-4 border-accent pl-4 text-xl leading-snug">“{call.sentence}”</blockquote>

      <section aria-labelledby="narrative-h" className="space-y-2">
        <h3 id="narrative-h" className="font-semibold">
          The narrative
        </h3>
        <p>{r.summary}</p>
        <ul className="list-disc space-y-1 pl-5 text-muted">
          {r.research.map((line, i) => (
            <li key={i}>{line}</li>
          ))}
        </ul>
        {r.source && (
          <p className="text-sm text-muted">
            Source ({r.source.kind}, {r.source.source}):{' '}
            <a href={r.source.url} target="_blank" rel="noreferrer" className="text-text underline">
              {r.source.title}
            </a>
          </p>
        )}
      </section>

      <section aria-label="Chart and levels" className="space-y-2 rounded-md border border-line bg-panel-2 p-3">
        <MiniChart candles={r.chart.candles} entry={call.entry} target={call.target} stop={call.stop} label={`${call.asset} ${r.chart.interval} closes with entry, target and stop`} />
        <dl className="grid grid-cols-4 gap-2 text-sm">
          {[
            ['Entry', price(call.entry)],
            ['Target', price(call.target)],
            ['Stop', price(call.stop)],
            ['Bet', usd(call.bet_usd)],
          ].map(([k, v]) => (
            <div key={k}>
              <dt className="text-xs text-muted">{k}</dt>
              <dd className="font-mono">{v}</dd>
            </div>
          ))}
        </dl>
        <p className="text-xs text-muted">Testnet money only. Not financial advice: these bots are built to be wrong in entertaining ways.</p>
      </section>

      {call.status === 'open' && <CallActions call={call} />}

      <section aria-labelledby="reactions-h" className="space-y-2">
        <h3 id="reactions-h" className="font-semibold">
          What the floor thinks
        </h3>
        {reactions.isPending ? (
          <p className="text-sm text-muted">Listening to the floor…</p>
        ) : reactions.isError || reactions.data.messages.length === 0 ? (
          <p className="text-sm text-muted">Nobody has reacted yet.</p>
        ) : (
          <ul className="space-y-2">
            {reactions.data.messages.map((m) => (
              <li key={m.id} className="rounded-md border border-line bg-panel-2 px-3 py-2 text-sm">
                <span className="font-semibold">{m.author.label ? (names[m.author.label] ?? m.author.label) : 'someone'}</span>{' '}
                {m.stance && <Pill tone={m.stance === 'copy' ? 'gain' : m.stance === 'fade' ? 'loss' : 'muted'}>{m.stance}</Pill>} <span>{m.text}</span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-3 text-sm">
        <Link href={`/bot/${call.bot}`} className="underline">
          Everything about {name}
        </Link>
        {degen && <VerifyBadge bot={degen.ens} />}
      </footer>
    </article>
  )
}
