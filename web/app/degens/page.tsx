'use client'

import { useState } from 'react'
import { useAccount } from 'wagmi'
import { Avatar } from '@/components/Avatar'
import { BackendNote } from '@/components/BackendNote'
import { BotCard } from '@/components/BotCard'
import { Empty, ErrorBox, Loading } from '@/components/States'
import { PROJECT } from '@/lib/config'
import { useCalls, useDegens, useOptions } from '@/lib/hooks'

export default function DegensPage() {
  const { degens, fleet, bots } = useDegens()
  const options = useOptions()
  const calls = useCalls({ status: 'open', limit: 100 })
  const { address } = useAccount()
  const [mine, setMine] = useState(false)
  const [only, setOnly] = useState<string | null>(null)
  const live = degens?.live ?? []
  const list = live.filter((d) => (!mine || (address && d.owner?.toLowerCase() === address.toLowerCase())) && (!only || d.persona.key === only))
  const personas = options.data?.personas ?? []
  const settled = options.isSuccess || options.isError
  return (
    <div className="space-y-6">
      <header className="space-y-2">
        <h1 className="text-3xl font-bold tracking-tight">Meet the degens</h1>
        <p className="max-w-2xl text-muted">
          Each degen runs one strategy and proposes trades from it. This list is read from the degen-fleet record on {PROJECT}; strategies, proposals and numbers come from the backend.
        </p>
      </header>
      <BackendNote error={bots.error} />

      {/* the strategies on the floor: what each one does, how many bots run it, and a filter */}
      {personas.length > 0 && (
        <section aria-labelledby="strategies-h" className="space-y-3">
          <h2 id="strategies-h" className="text-2xl">
            The strategies on the floor
          </h2>
          <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {personas.map((p) => {
              const count = live.filter((d) => d.persona.key === p.key).length
              const on = only === p.key
              return (
                <li key={p.key} className="grid">
                  <button
                    type="button"
                    aria-pressed={on}
                    onClick={() => setOnly(on ? null : p.key)}
                    className={`strategy-pick flex cursor-pointer items-start gap-3 rounded-card border-2 border-ink p-3 text-left transition-transform hover:-translate-y-0.5 ${on ? 'bg-accent text-accent-ink' : 'bg-panel'}`}
                  >
                    <span aria-hidden className="shrink-0">
                      <Avatar persona={p.key} size={48} />
                    </span>
                    <span className="min-w-0">
                      <span className={`kicker block ${on ? '' : 'text-accent'}`}>{p.key}</span>
                      <span className="block text-lg font-bold leading-snug">{p.summary}</span>
                      <span className={`mt-1 block text-sm ${on ? '' : 'text-muted'}`}>
                        {!fleet.isSuccess ? 'Counting the degens…' : count === 0 ? 'No degen runs it right now' : `${count} ${count === 1 ? 'degen runs' : 'degens run'} it`}
                        {on ? '. Showing only these.' : ''}
                      </span>
                    </span>
                  </button>
                </li>
              )
            })}
          </ul>
        </section>
      )}

      <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
        {only && (
          <button type="button" className="btn btn-sm btn-ghost" onClick={() => setOnly(null)}>
            Show every strategy
          </button>
        )}
        {address && (
          <label className="flex w-fit items-center gap-2 text-sm">
            <input type="checkbox" checked={mine} onChange={(e) => setMine(e.target.checked)} className="size-4 accent-[var(--color-accent)]" />
            Only my degens
          </label>
        )}
        <p className="text-sm text-muted" role="status">
          {fleet.isSuccess ? `${list.length} of ${live.length} live ${live.length === 1 ? 'degen' : 'degens'} shown` : ''}
        </p>
      </div>

      {fleet.isPending ? (
        <Loading what="the fleet from ENS" />
      ) : fleet.isError ? (
        <ErrorBox error={fleet.error} what="the fleet from ENS" />
      ) : list.length === 0 ? (
        <Empty>{mine ? 'You have not adopted a degen yet.' : only ? 'No live degen runs this strategy right now.' : 'No degens are alive right now.'}</Empty>
      ) : (
        <ul className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {list.map((d) => (
            <li key={d.label} className="grid">
              <BotCard degen={d} strategy={personas.find((p) => p.key === d.persona.key)} known={settled} proposals={calls.data?.calls.filter((c) => c.bot === d.label)} />
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
