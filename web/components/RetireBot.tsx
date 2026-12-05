'use client'

// The owner's way to delete a bot: one button on its page, a confirmation that says what
// happens. The backend moves the ENS name under the graveyard and closes
// what the bot holds; the web app never writes to ENS itself.
import { useMutation, useQueryClient } from '@tanstack/react-query'
import Link from 'next/link'
import { useRef } from 'react'
import { useAccount } from 'wagmi'
import { useDevice } from '@/lib/device'
import { api } from '@/lib/api'
import type { Degen } from '@/lib/degens'
import { errorText, useSigner } from '@/lib/hooks'
import { retireMessage } from '@/lib/signing'

export function RetireBot({ degen }: { degen: Degen }) {
  const { address } = useAccount()
  const signer = useSigner()
  const device = useDevice()
  const qc = useQueryClient()
  const dialog = useRef<HTMLDialogElement>(null)
  const retire = useMutation({
    mutationFn: async () => {
      if (device.supported) return device.run('retire', {}, degen.label)
      const { user, auth } = await signer.sign('Retire', (issuedAt) => retireMessage({ label: degen.label, issuedAt }))
      return api.retire(degen.label, { user, auth })
    },
    onSuccess: () => Promise.all([qc.invalidateQueries({ queryKey: ['ens'] }), qc.invalidateQueries({ queryKey: ['api'] })]),
  })

  const mine = !!address && !!degen.owner && address.toLowerCase() === degen.owner.toLowerCase()
  if (retire.data)
    return (
      <section aria-labelledby="retire-h" className="panel space-y-2 p-5">
        <h2 id="retire-h" className="text-xl [text-shadow:none]">
          {degen.displayName} is retired
        </h2>
        <p role="status">
          The name is now <span className="break-all font-mono text-sm">{retire.data.grave.name}</span>. Orders closed on your test account: {retire.data.orders_closed}
          {retire.data.orders_failed > 0 && <span className="text-loss">, could not be closed: {retire.data.orders_failed} (close them on the venue yourself)</span>}.
        </p>
        <p>
          <Link href="/graveyard" className="underline">
            Visit the graveyard
          </Link>{' '}
          or{' '}
          <Link href="/adopt" className="underline">
            adopt a new degen
          </Link>
          .
        </p>
      </section>
    )
  if (!mine || degen.status !== 'alive') return null

  return (
    <section aria-labelledby="retire-h" className="panel flex flex-wrap items-center justify-between gap-4 p-5">
      <div className="max-w-xl space-y-1">
        <h2 id="retire-h" className="text-xl [text-shadow:none]">
          Retire {degen.displayName}
        </h2>
        <p className="text-sm text-muted">Sends your degen to the graveyard for good. You can adopt a new one afterwards.</p>
      </div>
      <button type="button" className="btn btn-ghost text-loss [--btn-shadow:var(--color-loss)]" onClick={() => dialog.current?.showModal()}>
        Retire this degen
      </button>

      <dialog
        ref={dialog}
        aria-labelledby="retire-confirm-h"
        onClick={(e) => e.target === dialog.current && !retire.isPending && dialog.current?.close()}
        onCancel={(e) => retire.isPending && e.preventDefault()}
        className="m-auto w-[min(34rem,calc(100vw-1.5rem))] rounded-card border-2 border-ink bg-panel p-0 text-text shadow-[8px_8px_0_var(--color-loss)] backdrop:bg-[#0e1a2b]/60"
      >
        <div className="space-y-4 p-6">
          <h2 id="retire-confirm-h" className="text-2xl [text-shadow:none]">
            Retire {degen.displayName} for good?
          </h2>
          <ul className="list-disc space-y-1 pl-5">
            <li>
              <span className="break-all font-mono text-sm">{degen.name}</span> moves under the graveyard and stops trading.
            </li>
            <li>Its open proposals close, and the test orders it holds for you are closed on {degen.venue || 'its venue'}.</li>
            <li>This cannot be undone, and the name cannot be used again.</li>
          </ul>
          <p className="text-sm text-muted">The move on Sepolia takes about a minute.</p>
          <p role="status" aria-live="polite" className="min-h-6 text-sm">
            {retire.error ? <span className="text-loss">{errorText(retire.error)}</span> : retire.isPending ? 'Moving the name under the graveyard. Keep this page open.' : null}
          </p>
          <div className="flex flex-wrap justify-end gap-3">
            <button type="button" className="btn btn-ghost" disabled={retire.isPending} onClick={() => dialog.current?.close()}>
              Keep it
            </button>
            <button type="button" className="btn btn-primary" disabled={retire.isPending} onClick={() => retire.mutate()}>
              {retire.isPending ? 'Retiring…' : 'Confirm retirement'}
            </button>
          </div>
        </div>
      </dialog>
    </section>
  )
}
