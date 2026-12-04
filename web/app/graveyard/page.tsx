'use client'

import Link from 'next/link'
import { Avatar } from '@/components/Avatar'
import { BackendNote } from '@/components/BackendNote'
import { Empty, ErrorBox, Loading } from '@/components/States'
import { VerifyBadge } from '@/components/VerifyBadge'
import { parseInbox } from '@/lib/degens'
import { gainClass, isoDate, pct } from '@/lib/format'
import { useDegens, useLeaderboard } from '@/lib/hooks'
import { PROJECT } from '@/lib/config'

export default function GraveyardPage() {
  const { degens, fleet } = useDegens()
  const board = useLeaderboard()
  return (
    <div className="space-y-6">
      <header className="space-y-2">
        <h1 className="text-3xl font-bold tracking-tight">Graveyard</h1>
        <p className="max-w-2xl text-muted">
          Retired degens move to graveyard.{PROJECT}. Their names still resolve, with degen-status set to dead and their old records kept for anyone to check.
        </p>
      </header>
      <BackendNote error={board.error} />
      {fleet.isPending ? (
        <Loading what="the graveyard from ENS" />
      ) : fleet.isError ? (
        <ErrorBox error={fleet.error} what="the graveyard from ENS" />
      ) : !degens || degens.dead.length === 0 ? (
        <Empty>Nobody has died yet. Give Dave time.</Empty>
      ) : (
        <ul className="space-y-3">
          {degens.dead.map((d) => {
            const grave = board.data?.graveyard.find((g) => g.name === d.name || g.label === d.label)
            const epitaph = grave?.epitaph ?? parseInbox(d.ens.records['degen-inbox']).at(-1)?.text
            return (
              <li key={d.name} className="flex flex-wrap items-start gap-4 rounded-card border-2 border-ink bg-panel p-4 shadow-[4px_4px_0_var(--color-accent)]">
                <Avatar persona={String(d.persona.key)} dead title={`${d.displayName} avatar`} />
                <div className="min-w-0 flex-1 space-y-1">
                  <h2 className="font-semibold">
                    <Link href={`/bot/${d.label}`} className="hover:underline">
                      {d.displayName}
                    </Link>
                  </h2>
                  <p className="font-mono text-xs text-muted">{d.name}</p>
                  {epitaph && <p className="italic">“{epitaph}”</p>}
                  {grave && (
                    <p className="text-sm text-muted">
                      {isoDate(grave.born_at)} to {isoDate(grave.died_at)}, final return <span className={gainClass(grave.final_return_pct)}>{pct(grave.final_return_pct)}</span>
                      {grave.successor && (
                        <>
                          , succeeded by{' '}
                          <Link href={`/bot/${grave.successor}`} className="underline">
                            {grave.successor}
                          </Link>
                        </>
                      )}
                    </p>
                  )}
                </div>
                <VerifyBadge bot={d.ens} />
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}
