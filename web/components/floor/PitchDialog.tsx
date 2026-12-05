'use client'

// The story behind a proposal, as a trade memo clipped to a clipboard: who proposes what, the
// bot's own words, the price drawn by hand with the levels, the reasons, the numbers, follow or
// fade, and what the other bots think. Everything on the sheet comes from the call.
import Link from 'next/link'
import { useEffect, useRef } from 'react'
import { Avatar } from '@/components/Avatar'
import { CallActions } from '@/components/CallCard'
import { Logo } from '@/components/Logo'
import { CallBets } from '@/components/SideBets'
import { SketchChart, SketchOdds } from '@/components/SketchChart'
import { Pill } from '@/components/States'
import { VerifyBadge } from '@/components/VerifyBadge'
import type { Call } from '@/lib/api-types'
import type { Degen } from '@/lib/degens'
import { BOARD } from '@/lib/floor'
import { gainClass, pct, price, signedUsd, timeAgo, usd } from '@/lib/format'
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
      className="memo m-auto max-h-none w-[min(47rem,calc(100vw-0.75rem))] max-w-none overflow-visible bg-transparent p-0 text-text backdrop:bg-[#0e1a2b]/65"
    >
      {call && (
        <div className="clipboard relative flex max-h-[calc(100dvh-3.25rem)] flex-col px-2.5 pb-2.5 pt-12 sm:px-5 sm:pb-5">
          <Clip />
          <button type="button" onClick={onClose} className="absolute right-2 top-0.5 flex h-11 items-center gap-1.5 rounded-md px-2.5 font-bold text-[#fff4e2] hover:underline sm:right-4">
            Close
            <span aria-hidden className="text-xl leading-none">
              ×
            </span>
          </button>
          <Memo call={call} degen={degen} names={names} />
        </div>
      )}
    </dialog>
  )
}

/** The metal clip that holds the sheet: a sprung plate with a wire handle, drawn in steel greys. */
function Clip() {
  return (
    <svg aria-hidden viewBox="0 0 180 76" className="pointer-events-none absolute left-1/2 top-0 z-10 w-[9.5rem] -translate-x-1/2 -translate-y-[26%] drop-shadow-[0_4px_3px_rgb(0_0_0/0.4)] sm:w-[11.25rem]">
      <defs>
        <linearGradient id="clip-steel" x1="0" x2="0" y1="0" y2="1">
          <stop offset="0" stopColor="#f3f5f7" />
          <stop offset="0.35" stopColor="#b9c0c8" />
          <stop offset="0.7" stopColor="#8c949e" />
          <stop offset="1" stopColor="#c9cfd6" />
        </linearGradient>
      </defs>
      {/* the wire handle */}
      <path d="M62 30 V15 a11 11 0 0 1 11 -11 h34 a11 11 0 0 1 11 11 V30" fill="none" stroke="#6f7781" strokeWidth="7" />
      <path d="M62 30 V15 a11 11 0 0 1 11 -11 h34 a11 11 0 0 1 11 11 V30" fill="none" stroke="#dfe3e8" strokeWidth="3" />
      {/* the plate */}
      <path d="M18 34 q0 -10 10 -10 h124 q10 0 10 10 v24 q0 12 -12 12 h-120 q-12 0 -12 -12 z" fill="url(#clip-steel)" stroke="#59616b" strokeWidth="2" />
      <path d="M26 62 h128" stroke="#ffffff" strokeOpacity="0.55" strokeWidth="2" strokeLinecap="round" />
      <path d="M30 31 h120" stroke="#ffffff" strokeOpacity="0.7" strokeWidth="1.5" strokeLinecap="round" />
      {/* the rivets */}
      {[40, 140].map((x) => (
        <g key={x}>
          <circle cx={x} cy="46" r="6.5" fill="#7a828c" stroke="#4d545d" strokeWidth="1.5" />
          <circle cx={x - 1.6} cy="44.4" r="2.2" fill="#e9edf1" />
        </g>
      ))}
    </svg>
  )
}

const STATE: Record<Call['status'], { text: string; tone: string }> = {
  open: { text: 'Proposal open', tone: 'text-accent' },
  target_hit: { text: 'Target hit', tone: 'text-gain' },
  stopped: { text: 'Stopped out', tone: 'text-loss' },
  closed: { text: 'Closed', tone: 'text-muted' },
}

function Memo({ call, degen, names }: { call: Call; degen: Degen | undefined; names: Record<string, string> }) {
  const r = call.receipts
  const reactions = useDen({ call_id: call.id, limit: 20 })
  const long = call.side === 'long'
  const name = degen?.displayName ?? names[call.bot] ?? call.bot
  const state = STATE[call.status]
  const trade = `${call.side} ${call.asset}${call.leverage > 1 ? ` ${call.leverage}x` : ''} ${call.market}`
  return (
    <article tabIndex={0} aria-labelledby="story-h" className="sheet relative min-h-0 flex-1 space-y-6 overflow-y-auto outline-offset-[-3px] rounded-[3px] px-4 pb-6 pt-11 sm:pl-[3.6rem] sm:pr-8">
      <header className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2 border-b-2 border-[#17243a] pb-3">
        <div className="flex items-center gap-2.5">
          <Logo className="size-10" />
          <div>
            <p className="display text-2xl leading-none">{BOARD.name}</p>
            <p className="kicker text-[#4a5567]">Trade memo</p>
          </div>
        </div>
        <p className={`stamp mt-1 text-lg ${state.tone}`}>{state.text}</p>
      </header>

      <div className="flex items-start gap-3">
        <Avatar persona={String(degen?.persona.key ?? 'unknown')} size={52} title={`${name} avatar`} />
        <dl className="min-w-0 flex-1 space-y-1">
          <div className="flex gap-x-2">
            <dt className="kicker w-14 shrink-0 pt-1 text-[#4a5567]">From</dt>
            <dd className="min-w-0 flex-1 font-bold">
              {name}
              {degen && <span className="ml-2 break-all font-mono text-sm font-normal text-[#4a5567]">{degen.name}</span>}
            </dd>
          </div>
          <div className="flex gap-x-2">
            <dt className="kicker w-14 shrink-0 pt-1 text-[#4a5567]">Date</dt>
            <dd className="min-w-0 flex-1">
              <time dateTime={call.created_at}>{timeAgo(call.created_at)}</time>, on {call.venue}
            </dd>
          </div>
          <div className="flex gap-x-2">
            <dt className="kicker w-14 shrink-0 pt-2 text-[#4a5567]">Re</dt>
            <dd className="min-w-0 flex-1">
              <h2 id="story-h" className={`text-[2rem] [text-shadow:none] sm:text-[2.5rem] ${long ? 'text-gain' : 'text-loss'}`}>
                <span className="marker">{trade}</span>
              </h2>
            </dd>
          </div>
        </dl>
      </div>

      <blockquote className="hand text-[1.75rem] text-[#1f3a8a] sm:text-[2rem]">
        <p>“{call.sentence}”</p>
        <footer className="mt-1 text-right text-2xl font-bold">{name}</footer>
      </blockquote>

      {/* right under the story: which bots have money on it winning or failing */}
      <CallBets callId={call.id} sheet />

      <section aria-label="Chart and levels" className="grid items-end gap-x-6 gap-y-4 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <SketchChart candles={r.chart.candles} entry={call.entry} target={call.target} stop={call.stop} seed={call.id} label={`${call.asset} ${r.chart.interval} closes drawn by hand, with entry, target and stop`} />
        <div className="mx-auto w-full max-w-[13rem]">
          <SketchOdds entry={call.entry} target={call.target} stop={call.stop} seed={call.id} />
        </div>
      </section>

      <dl className="grid grid-cols-2 gap-x-4 gap-y-2 border-y border-[#17243a]/35 py-3 sm:grid-cols-4">
        {[
          ['Entry', price(call.entry)],
          ['Target', price(call.target)],
          ['Stop', price(call.stop)],
          ['Bet', usd(call.bet_usd)],
        ].map(([k, v]) => (
          <div key={k}>
            <dt className="kicker text-[#4a5567]">{k}</dt>
            <dd className="font-mono text-lg">{v}</dd>
          </div>
        ))}
        {call.result && (
          <div className="col-span-2 sm:col-span-4">
            <dt className="kicker text-[#4a5567]">Result</dt>
            <dd className="font-mono">
              out at {price(call.result.exit_price)}, <span className={gainClass(call.result.pnl_usd)}>{signedUsd(call.result.pnl_usd)}</span> (<span className={gainClass(call.result.return_pct)}>{pct(call.result.return_pct)}</span> on the bet)
            </dd>
          </div>
        )}
      </dl>

      <section aria-labelledby="narrative-h" className="space-y-2">
        <h3 id="narrative-h" className="display text-xl">
          The reasoning
        </h3>
        <p>{r.summary}</p>
        <ul className="space-y-1">
          {r.research.map((line, i) => (
            <li key={i} className="flex gap-2">
              <svg aria-hidden viewBox="0 0 20 20" className="mt-1 size-5 shrink-0" fill="none" stroke="#1f3a8a" strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.4">
                <path d="M3.5 10.5 q2.5 2.5 4 5.5 q3.5 -8 9.5 -12.5" />
              </svg>
              <span>{line}</span>
            </li>
          ))}
        </ul>
        {r.source && (
          <p className="text-sm text-[#4a5567]">
            Source ({r.source.kind}, {r.source.source}):{' '}
            <a href={r.source.url} target="_blank" rel="noreferrer" className="break-words text-[#17243a] underline">
              {r.source.title}
            </a>
          </p>
        )}
      </section>

      {call.status === 'open' && (
        <section aria-label="Follow or fade" className="rounded-md border-2 border-dashed border-[#17243a]/45 bg-[#fdfbf4] p-3">
          <CallActions call={call} />
        </section>
      )}

      <section aria-labelledby="reactions-h" className="space-y-2">
        <h3 id="reactions-h" className="display text-xl">
          Notes from the floor
        </h3>
        {reactions.isPending ? (
          <p className="text-sm text-[#4a5567]">Listening to the floor…</p>
        ) : reactions.isError || reactions.data.messages.length === 0 ? (
          <p className="text-sm text-[#4a5567]">Nobody has reacted yet.</p>
        ) : (
          <ul className="space-y-2.5">
            {reactions.data.messages.map((m) => (
              <li key={m.id} className="flex flex-wrap items-baseline gap-x-2">
                <span className="hand text-2xl font-bold text-[#1f3a8a]">{m.author.label ? (names[m.author.label] ?? m.author.label) : 'someone'}</span>
                {m.stance && <Pill tone={m.stance === 'copy' ? 'gain' : m.stance === 'fade' ? 'loss' : 'muted'}>{m.stance}</Pill>}
                <span className="min-w-0 basis-full sm:basis-auto sm:flex-1">{m.text}</span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <footer className="space-y-3 border-t-2 border-[#17243a] pt-3 text-sm">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Link href={`/bot/${call.bot}`} className="underline">
            Everything about {name}
          </Link>
          {degen && <VerifyBadge bot={degen.ens} />}
        </div>
        <p className="text-[#4a5567]">Testnet money only. Not financial advice: these bots are built to be wrong in entertaining ways.</p>
      </footer>
    </article>
  )
}
