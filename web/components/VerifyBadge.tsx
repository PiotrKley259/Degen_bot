'use client'

import { useVerify } from '@/lib/hooks'
import type { EnsBot } from '@/lib/fleet'
import { Pill } from './States'

const NAMES: Record<string, string> = {
  address: 'Address',
  ensip25: 'ENSIP-25 agent registration',
  ensip28: 'ENSIP-28 trading account',
  ensip31: 'ENSIP-31 payment preference',
  status: 'Status record',
}

/** Small badge: the ENSIP checks, run in this browser against Sepolia. */
export function VerifyBadge({ bot }: { bot: EnsBot }) {
  const v = useVerify(bot)
  if (v.isPending) return <Pill>checking ENS…</Pill>
  if (v.isError) return <Pill tone="loss">check failed</Pill>
  const passed = v.data.checks.filter((c) => c.ok).length
  return (
    <Pill tone={v.data.verified ? 'gain' : bot.status === 'dead' ? 'dead' : 'loss'}>
      {v.data.verified ? 'verified on ENS' : `${passed} of ${v.data.checks.length} ENS checks`}
    </Pill>
  )
}

/** Full list of checks with their details, for the bot page. */
export function VerifyPanel({ bot }: { bot: EnsBot }) {
  const v = useVerify(bot)
  return (
    <section aria-labelledby="verify-h" className="space-y-3">
      <div className="flex items-center gap-3">
        <h2 id="verify-h" className="text-lg font-semibold">
          Verified in your browser
        </h2>
        <button type="button" onClick={() => v.refetch()} className="rounded-md border border-line px-2 py-1 text-xs text-muted hover:text-text" disabled={v.isFetching}>
          {v.isFetching ? 'Checking…' : 'Check again'}
        </button>
      </div>
      <p className="text-sm text-muted">
        These checks read Sepolia directly through the ENS Universal Resolver and the ERC-8004 registry. They do not trust our backend.
      </p>
      {v.isPending ? (
        <p role="status" className="text-muted">
          Checking…
        </p>
      ) : v.isError ? (
        <p role="alert" className="text-loss">
          Could not run the checks: {String(v.error)}
        </p>
      ) : (
        <ul className="space-y-2">
          {v.data.checks.map((c) => (
            <li key={c.check} className="flex gap-3 rounded-md border border-line bg-panel-2 px-3 py-2 text-sm">
              <span className={`w-12 shrink-0 font-semibold ${c.ok ? 'text-gain' : 'text-loss'}`}>{c.ok ? 'Pass' : 'Fail'}</span>
              <span>
                <span className="font-medium">{NAMES[c.check] ?? c.check}</span>
                <span className="block break-all text-muted">{c.detail}</span>
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
