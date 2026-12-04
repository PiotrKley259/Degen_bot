import Link from 'next/link'
import type { Degen } from '@/lib/degens'
import { gainClass, pct, score, shortAddress } from '@/lib/format'
import { Avatar } from './Avatar'
import { Pill } from './States'
import { VerifyBadge } from './VerifyBadge'

export function BotCard({ degen }: { degen: Degen }) {
  const live = degen.live
  const dead = degen.status === 'dead'
  return (
    <article className={`flex flex-col gap-3 rounded-card border bg-panel p-4 ${live?.is_king ? 'border-crown/60' : 'border-line'}`}>
      <div className="flex items-start gap-3">
        <Avatar persona={String(degen.persona.key)} dead={dead} title={`${degen.displayName} avatar`} />
        <div className="min-w-0 flex-1">
          <h3 className="truncate font-semibold">
            <Link href={`/bot/${degen.label}`} className="hover:underline">
              {degen.displayName}
            </Link>
          </h3>
          <p className="truncate font-mono text-xs text-muted">{degen.name}</p>
          <div className="mt-1 flex flex-wrap gap-1">
            {live?.is_king && <Pill tone="crown">King of Degenerates</Pill>}
            {dead ? <Pill tone="dead">retired</Pill> : live ? <Pill>{live.mood}</Pill> : null}
            <Pill>{degen.venue || 'no venue'}</Pill>
            {degen.persona.gen > 1 && <Pill>gen {degen.persona.gen}</Pill>}
          </div>
        </div>
      </div>
      <dl className="grid grid-cols-3 gap-2 text-sm">
        <div>
          <dt className="text-xs text-muted">Return</dt>
          <dd className={live ? gainClass(live.pnl.return_pct) : 'text-muted'}>{live ? pct(live.pnl.return_pct) : '–'}</dd>
        </div>
        <div>
          <dt className="text-xs text-muted">Score</dt>
          <dd>{live ? score(live.score) : '–'}</dd>
        </div>
        <div>
          <dt className="text-xs text-muted">Rank</dt>
          <dd>{live?.rank ?? '–'}</dd>
        </div>
      </dl>
      <div className="mt-auto flex flex-wrap items-center justify-between gap-2 text-xs text-muted">
        <span>{degen.owner ? `owner ${shortAddress(degen.owner)}` : 'house bot'}</span>
        <VerifyBadge bot={degen.ens} />
      </div>
    </article>
  )
}
