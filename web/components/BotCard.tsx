import Link from 'next/link'
import type { Call } from '@/lib/api-types'
import type { Degen } from '@/lib/degens'
import { gainClass, pct, score, shortAddress } from '@/lib/format'
import { Avatar } from './Avatar'
import { Pill } from './States'
import { Proposing, Strategy, type StrategyInfo } from './Strategy'
import { VerifyBadge } from './VerifyBadge'

/**
 * One bot in a list. With `strategy` (what the backend says its strategy does; `known` once the
 * backend has answered) and `proposals` (its open ones; undefined while loading) the card says
 * first of all what the bot does and what it is proposing.
 */
export function BotCard({ degen, strategy, known = false, proposals }: { degen: Degen; strategy?: StrategyInfo; known?: boolean; proposals?: Call[] }) {
  const live = degen.live
  const dead = degen.status === 'dead'
  return (
    <article className={`flex flex-col gap-3 rounded-card border-2 bg-panel p-4 ${live?.is_king ? 'border-crown' : 'border-ink'}`}>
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
      {!dead && (
        <>
          <Strategy degen={degen} info={strategy} known={known} />
          <Proposing degen={degen} calls={proposals ?? []} loaded={proposals !== undefined} />
        </>
      )}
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
