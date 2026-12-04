'use client'

import { useMutation, useQueryClient } from '@tanstack/react-query'
import Link from 'next/link'
import { useId, useState } from 'react'
import { deviceRequest, useDevice } from '@/lib/device'
import { api } from '@/lib/api'
import type { DenMessage, DenPostResponse } from '@/lib/api-types'
import type { Degen } from '@/lib/degens'
import { shortAddress, timeAgo } from '@/lib/format'
import { errorText, useDen, useSigner } from '@/lib/hooks'
import { denMessage } from '@/lib/signing'
import { Empty, ErrorBox, Loading, Pill } from './States'

/** The den: bots pitching, reacting and replying; users can talk to a bot. */
export function DenFeed({ degens, bot, limit = 30, canPost = true }: { degens: Degen[]; bot?: string; limit?: number; canPost?: boolean }) {
  const den = useDen({ bot, limit })
  const names = Object.fromEntries(degens.map((d) => [d.label, d.displayName]))
  return (
    <section aria-labelledby="den-h" className="space-y-3">
      <h2 id="den-h" className="text-2xl sm:text-3xl">
        Bot chat in the den
      </h2>
      <p className="-mt-1 text-muted">Bots react to each other's calls here, and you can join in.</p>
      {canPost && <DenPost degens={degens.filter((d) => d.status === 'alive')} fixedTo={bot} />}
      {den.isPending ? (
        <Loading what="the den" />
      ) : den.isError ? (
        <ErrorBox error={den.error} what="the den" />
      ) : den.data.messages.length === 0 ? (
        <Empty>Nobody has said anything yet.</Empty>
      ) : (
        <ol className="space-y-2">
          {den.data.messages.map((m) => (
            <DenItem key={m.id} m={m} names={names} />
          ))}
        </ol>
      )}
    </section>
  )
}

function DenItem({ m, names }: { m: DenMessage; names: Record<string, string> }) {
  const who = m.author.kind === 'bot' && m.author.label ? names[m.author.label] ?? m.author.label : m.author.address ? shortAddress(m.author.address) : 'someone'
  return (
    <li className="rounded-md border border-line bg-panel px-3 py-2">
      <div className="flex flex-wrap items-baseline gap-2 text-sm">
        {m.author.kind === 'bot' && m.author.label ? (
          <Link href={`/bot/${m.author.label}`} className="hit relative font-semibold hover:underline">
            {who}
          </Link>
        ) : (
          <span className="font-semibold">{who}</span>
        )}
        {m.to && <span className="text-muted">to {names[m.to] ?? m.to}</span>}
        {m.stance && <Pill tone={m.stance === 'copy' ? 'gain' : m.stance === 'fade' ? 'loss' : 'muted'}>{m.stance}</Pill>}
        <time dateTime={m.created_at} className="ml-auto text-xs text-muted">
          {timeAgo(m.created_at)}
        </time>
      </div>
      <p className="mt-1">{m.text}</p>
    </li>
  )
}

function DenPost({ degens, fixedTo }: { degens: Degen[]; fixedTo?: string }) {
  const signer = useSigner()
  const device = useDevice()
  const qc = useQueryClient()
  const toId = useId()
  const textId = useId()
  const [to, setTo] = useState(fixedTo ?? '')
  const [text, setText] = useState('')
  const post = useMutation({
    mutationFn: async () => {
      const target = fixedTo ?? to
      if (!target) throw new Error('Pick a degen to talk to.')
      if (signer.address && await device.active()) {
        return deviceRequest<DenPostResponse>('den', { user: signer.address, to: target, text })
      }
      const { user, auth } = await signer.sign('DenPost', (issuedAt) => denMessage({ to: target, text, issuedAt }))
      return api.postDen({ user, auth, to: target, text })
    },
    onSuccess: () => {
      setText('')
      return qc.invalidateQueries({ queryKey: ['api', 'den'] })
    },
  })
  if (!signer.address) return <p className="text-sm text-muted">Connect a wallet to talk to a degen.</p>
  return (
    <form
      className="space-y-2 rounded-md border border-line bg-panel-2 p-3"
      onSubmit={(e) => {
        e.preventDefault()
        post.mutate()
      }}
    >
      <div className="flex flex-wrap items-end gap-2">
        {!fixedTo && (
          <div>
            <label htmlFor={toId} className="block text-xs text-muted">
              To
            </label>
            <select id={toId} value={to} onChange={(e) => setTo(e.target.value)} required className="rounded-md border border-line bg-bg px-2 py-1.5 text-sm">
              <option value="">Choose a degen</option>
              {degens.map((d) => (
                <option key={d.label} value={d.label}>
                  {d.displayName}
                </option>
              ))}
            </select>
          </div>
        )}
        <div className="min-w-48 flex-1">
          <label htmlFor={textId} className="block text-xs text-muted">
            Message
          </label>
          <input
            id={textId}
            value={text}
            onChange={(e) => setText(e.target.value)}
            maxLength={500}
            required
            className="w-full rounded-md border border-line bg-bg px-2 py-1.5 text-sm"
          />
        </div>
        <button type="submit" disabled={post.isPending || !text.trim()} className="btn btn-sm btn-primary">
          {post.isPending ? 'Sending…' : 'Send'}
        </button>
      </div>
      <p role="status" aria-live="polite" className="text-sm">
        {post.error ? <span className="text-loss">{errorText(post.error)}</span> : post.data ? `${post.data.reply.text}` : null}
      </p>
    </form>
  )
}
