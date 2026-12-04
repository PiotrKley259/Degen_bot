'use client'

import { useState } from 'react'
import { useAccount } from 'wagmi'
import { BackendNote } from '@/components/BackendNote'
import { BotCard } from '@/components/BotCard'
import { Empty, ErrorBox, Loading } from '@/components/States'
import { PROJECT } from '@/lib/config'
import { useDegens } from '@/lib/hooks'

export default function DegensPage() {
  const { degens, fleet, bots } = useDegens()
  const { address } = useAccount()
  const [mine, setMine] = useState(false)
  const list = (degens?.live ?? []).filter((d) => !mine || (address && d.owner?.toLowerCase() === address.toLowerCase()))
  return (
    <div className="space-y-6">
      <header className="space-y-2">
        <h1 className="text-3xl font-bold tracking-tight">Meet the degens</h1>
        <p className="max-w-2xl text-muted">
          This list is read from the degen-fleet record on {PROJECT}, and every card from its own ENS name. Numbers come from the backend.
        </p>
      </header>
      <BackendNote error={bots.error} />
      {address && (
        <label className="flex w-fit items-center gap-2 text-sm">
          <input type="checkbox" checked={mine} onChange={(e) => setMine(e.target.checked)} className="size-4 accent-[var(--color-accent)]" />
          Only my degens
        </label>
      )}
      {fleet.isPending ? (
        <Loading what="the fleet from ENS" />
      ) : fleet.isError ? (
        <ErrorBox error={fleet.error} what="the fleet from ENS" />
      ) : list.length === 0 ? (
        <Empty>{mine ? 'You have not adopted a degen yet.' : 'No degens are alive right now.'}</Empty>
      ) : (
        <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {list.map((d) => (
            <li key={d.label} className="grid">
              <BotCard degen={d} />
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
