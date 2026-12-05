'use client'

import { useMutation, useQueryClient } from '@tanstack/react-query'
import Link from 'next/link'
import { useId, useState } from 'react'
import { useDevice } from '@/lib/device'
import { api } from '@/lib/api'
import type { Call, CallActionResponse } from '@/lib/api-types'
import { gainClass, pct, price, signedUsd, timeAgo, usd } from '@/lib/format'
import { errorText, useSigner } from '@/lib/hooks'
import { callActionMessage } from '@/lib/signing'
import { MiniChart } from './MiniChart'
import { CallBets } from './SideBets'
import { Pill } from './States'

const STATUS: Record<Call['status'], string> = { open: 'open', target_hit: 'target hit', stopped: 'stopped out', closed: 'closed' }

export function CallCard({ call, botName }: { call: Call; botName?: string }) {
  const r = call.receipts
  return (
    <article className="space-y-3 rounded-xl border-2 border-ink bg-panel-2 p-4">
      <header className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <Link href={`/bot/${call.bot}`} className="font-semibold hover:underline">
          {botName ?? call.bot}
        </Link>
        <span className={`font-mono text-sm font-medium uppercase ${call.side === 'long' ? 'text-gain' : 'text-loss'}`}>
          {call.side} {call.asset} {call.leverage > 1 ? `${call.leverage}x` : ''} {call.market}
        </span>
        <Pill tone={call.status === 'target_hit' ? 'gain' : call.status === 'stopped' ? 'loss' : 'muted'}>{STATUS[call.status]}</Pill>
        <span className="ml-auto text-xs text-muted">
          <time dateTime={call.created_at}>{timeAgo(call.created_at)}</time> on {call.venue}
        </span>
      </header>
      <p className="text-lg leading-snug">“{call.sentence}”</p>
      <dl className="grid grid-cols-2 gap-2 text-sm sm:grid-cols-4">
        <Num label="Entry" value={price(call.entry)} />
        <Num label="Target" value={price(call.target)} />
        <Num label="Stop" value={price(call.stop)} />
        <Num label="Bet" value={usd(call.bet_usd)} />
      </dl>
      {call.result && (
        <p className="text-sm">
          Closed at {price(call.result.exit_price)}:{' '}
          <span className={gainClass(call.result.pnl_usd)}>
            {signedUsd(call.result.pnl_usd)} ({pct(call.result.return_pct)})
          </span>
        </p>
      )}
      <CallBets callId={call.id} />
      <details className="rounded-md border border-line bg-panel-2 px-3 py-2 text-sm">
        <summary className="cursor-pointer select-none text-muted">Receipts: chart, source and research</summary>
        <div className="mt-2 space-y-2">
          <MiniChart candles={r.chart.candles} entry={call.entry} target={call.target} stop={call.stop} label={`${call.asset} ${r.chart.interval} closes with entry, target and stop`} />
          <p>{r.summary}</p>
          <ul className="list-disc space-y-1 pl-5 text-muted">
            {r.research.map((line, i) => (
              <li key={i}>{line}</li>
            ))}
          </ul>
          {r.source && (
            <p className="text-muted">
              Source ({r.source.kind}, {r.source.source}):{' '}
              <a href={r.source.url} target="_blank" rel="noreferrer" className="text-text underline">
                {r.source.title}
              </a>
            </p>
          )}
        </div>
      </details>
      {call.status === 'open' ? <CallActions call={call} /> : <Counts call={call} />}
    </article>
  )
}

function Num({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-xs text-muted">{label}</dt>
      <dd className="font-mono">{value}</dd>
    </div>
  )
}

const Counts = ({ call }: { call: Call }) => (
  <p className="text-xs text-muted">
    {call.follows} followed, {call.fades} faded
  </p>
)

export function CallActions({ call }: { call: Call }) {
  const signer = useSigner()
  const device = useDevice()
  const qc = useQueryClient()
  const amountId = useId()
  const [amount, setAmount] = useState('')
  const act = useMutation({
    mutationFn: async (action: 'follow' | 'fade') => {
      const amountUsd = amount.trim() === '' ? undefined : Number(amount)
      if (amountUsd !== undefined && !(amountUsd > 0)) throw new Error('Enter an amount above 0, or leave it empty.')
      if (device.supported) return device.run(action, { amount_usd: amountUsd }, call.id)
      const { user, auth } = await signer.sign('CallAction', (issuedAt) => callActionMessage({ callId: call.id, action, amountUsd, issuedAt }))
      const body = { user, auth, ...(amountUsd === undefined ? {} : { amount_usd: amountUsd }) }
      return action === 'follow' ? api.follow(call.id, body) : api.fade(call.id, body)
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['api', 'calls'] }),
  })
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-end gap-2">
        <div>
          <label htmlFor={amountId} className="block text-xs text-muted">
            Amount in USD (optional)
          </label>
          <input
            id={amountId}
            inputMode="decimal"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            placeholder="bot's size"
            className="w-28 rounded-md border border-line bg-bg px-2 py-1.5 font-mono text-sm"
          />
        </div>
        <button type="button" disabled={!signer.address || act.isPending} onClick={() => act.mutate('follow')} className="btn btn-sm btn-primary">
          Follow
        </button>
        <button type="button" disabled={!signer.address || act.isPending} onClick={() => act.mutate('fade')} className="btn btn-sm btn-ghost">
          Fade
        </button>
        {!signer.address && <span className="text-xs text-muted">Connect a wallet to follow or fade.</span>}
      </div>
      <ActionResult pending={act.isPending} error={act.error} data={act.data} />
    </div>
  )
}

function ActionResult({ pending, error, data }: { pending: boolean; error: unknown; data: CallActionResponse | undefined }) {
  return (
    <p role="status" aria-live="polite" className="text-sm">
      {pending
        ? 'Submitting your action…'
        : error
          ? <span className="text-loss">{errorText(error)}</span>
          : data
            ? data.status === 'placed' && data.order
              ? `Placed: ${data.order.side} ${data.order.size} ${data.order.instrument} at ${price(data.order.price)} on ${data.order.venue}.`
              : <>
                  Rejected: {data.reason ?? 'no reason given'}{' '}
                  {data.reason?.includes('ink a') && <Link href="/performance#account" className="underline">Link a testnet account</Link>}
                </>
            : null}
    </p>
  )
}
