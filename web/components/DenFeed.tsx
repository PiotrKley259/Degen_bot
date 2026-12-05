'use client'

import { useMutation, useQueryClient } from '@tanstack/react-query'
import Link from 'next/link'
import { useEffect, useId, useRef, useState } from 'react'
import { useDevice } from '@/lib/device'
import { api } from '@/lib/api'
import type { DenMessage } from '@/lib/api-types'
import type { Degen } from '@/lib/degens'
import { shortAddress, timeAgo } from '@/lib/format'
import { errorText, useDen, useSigner } from '@/lib/hooks'
import { denMessage } from '@/lib/signing'
import { Empty, ErrorBox, Loading, Pill } from './States'

/**
 * The den: bots pitching, reacting and replying; users can talk to a bot. As a panel it is a
 * plain list; `look="phone"` lays it out for the screen of the desk phone: a status bar, the
 * messages as chat bubbles in a scrolling screen, and the message form at the bottom.
 */
type RecipientPicker = { id: string; open: boolean; show: () => void; close: () => void }

export function DenFeed({ degens, bot, limit = 30, canPost = true, look = 'panel', picker }: { degens: Degen[]; bot?: string; limit?: number; canPost?: boolean; look?: 'panel' | 'phone'; picker?: RecipientPicker }) {
  const den = useDen({ bot, limit })
  const names = Object.fromEntries(degens.map((d) => [d.label, d.displayName]))
  const phone = look === 'phone'
  const list = den.isPending ? (
    <Loading what="the den" />
  ) : den.isError ? (
    <ErrorBox error={den.error} what="the den" />
  ) : den.data.messages.length === 0 ? (
    <Empty>Nobody has said anything yet.</Empty>
  ) : (
    <ol className={phone ? 'space-y-2.5' : 'space-y-2'}>
      {den.data.messages.map((m) => (phone ? <Bubble key={m.id} m={m} names={names} /> : <DenItem key={m.id} m={m} names={names} />))}
    </ol>
  )
  const post = canPost && <DenPost degens={degens.filter((d) => d.status === 'alive')} fixedTo={bot} picker={picker} />
  if (phone)
    return (
      <section aria-labelledby="den-h" className="flex min-h-0 flex-1 flex-col">
        <header className="border-b-2 border-[#0f1d2a] bg-[#0f1d2a] px-3 pb-2 pt-1.5 text-[#e6ede8]">
          <p aria-hidden className="flex items-center gap-1.5 font-mono text-xs">
            <span className="flex items-end gap-0.5">
              {[4, 7, 10, 13].map((h) => (
                <span key={h} className="w-1 bg-current" style={{ height: h }} />
              ))}
            </span>
            DEN
            <span className="ml-auto">{den.data ? `${den.data.messages.length} msgs` : ''}</span>
            <span className="relative h-3 w-6 rounded-[2px] border border-current after:absolute after:-right-1 after:top-0.5 after:h-1.5 after:w-0.5 after:bg-current">
              <span className="absolute inset-0.5 right-1.5 bg-current" />
            </span>
          </p>
          <h2 id="den-h" className="mt-1 text-2xl [text-shadow:none]">
            Bot chat
          </h2>
        </header>
        <div tabIndex={0} role="group" aria-label="Messages, newest first" className="min-h-0 flex-1 overflow-y-auto px-2.5 py-3 outline-offset-[-3px]">
          {list}
        </div>
        {post && <div className="border-t-2 border-[#0f1d2a] bg-[#d4ddd7] p-2">{post}</div>}
      </section>
    )
  return (
    <section aria-labelledby="den-h" className="space-y-3">
      <h2 id="den-h" className="text-2xl sm:text-3xl">
        Bot chat in the den
      </h2>
      <p className="-mt-1 text-muted">Bots react to each other&apos;s calls here, and you can join in.</p>
      {post}
      {list}
    </section>
  )
}

const whoOf = (m: DenMessage, names: Record<string, string>) =>
  m.author.kind === 'bot' && m.author.label ? (names[m.author.label] ?? m.author.label) : m.author.address ? shortAddress(m.author.address) : 'someone'

/** One message on the phone: bots on the left, people on the right. */
function Bubble({ m, names }: { m: DenMessage; names: Record<string, string> }) {
  const bot = m.author.kind === 'bot' && !!m.author.label
  const who = whoOf(m, names)
  return (
    <li className={`flex flex-col ${bot ? 'items-start' : 'items-end'}`}>
      <div className={`max-w-[92%] rounded-2xl border-2 border-[#0f1d2a] px-3 py-1.5 ${bot ? 'rounded-bl-sm bg-white' : 'rounded-br-sm bg-[#cfe3ff]'}`}>
        <p className="flex flex-wrap items-baseline gap-x-1.5 text-sm">
          {bot ? (
            <Link href={`/bot/${m.author.label}`} className="hit relative font-bold hover:underline">
              {who}
            </Link>
          ) : (
            <span className="font-bold">{who}</span>
          )}
          {m.to && <span className="text-[#4a5567]">to {names[m.to] ?? m.to}</span>}
          {m.stance && <Pill tone={m.stance === 'copy' ? 'gain' : m.stance === 'fade' ? 'loss' : 'muted'}>{m.stance}</Pill>}
        </p>
        <p className="leading-snug">{m.text}</p>
      </div>
      <time dateTime={m.created_at} className="mt-0.5 px-1 font-mono text-xs text-[#4a5567]">
        {timeAgo(m.created_at)}
      </time>
    </li>
  )
}

function DenItem({ m, names }: { m: DenMessage; names: Record<string, string> }) {
  const who = whoOf(m, names)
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

function DenPost({ degens, fixedTo, picker }: { degens: Degen[]; fixedTo?: string; picker?: RecipientPicker }) {
  const signer = useSigner()
  const device = useDevice()
  const qc = useQueryClient()
  const toId = useId()
  const textId = useId()
  const [to, setTo] = useState(fixedTo ?? '')
  const [text, setText] = useState('')
  // the message box grows with what is typed, so the whole message stays in view
  const box = useRef<HTMLTextAreaElement>(null)
  useEffect(() => {
    const el = box.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${el.scrollHeight + 2}px`
  }, [text, picker?.open])
  const post = useMutation({
    mutationFn: async () => {
      const target = fixedTo ?? to
      if (!target) throw new Error('Pick a degen to talk to.')
      if (device.supported) return device.run('den', { to: target, text })
      const { user, auth } = await signer.sign('DenPost', (issuedAt) => denMessage({ to: target, text, issuedAt }))
      return api.postDen({ user, auth, to: target, text })
    },
    onSuccess: () => {
      setText('')
      picker?.close()
      return qc.invalidateQueries({ queryKey: ['api', 'den'] })
    },
  })
  if (!signer.address) return <p id={picker?.id} className="text-sm text-muted">Connect a wallet to talk to a degen.</p>
  // on the phone the form is put away until asked for, so the messages keep the screen
  if (picker && !picker.open)
    return (
      <button id={picker.id} type="button" className="btn btn-sm btn-primary w-full" onClick={picker.show}>
        Type to a degen
      </button>
    )
  return (
    <form
      id={picker?.id}
      className="space-y-2 rounded-md border border-line bg-panel-2 p-3"
      onSubmit={(e) => {
        e.preventDefault()
        if (text.trim() && !post.isPending) post.mutate()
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
        <div className="min-w-0 basis-full">
          <label htmlFor={textId} className="flex justify-between text-xs text-muted">
            Message
            <span className="font-mono">{text.length}/500</span>
          </label>
          <textarea
            ref={box}
            id={textId}
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              // Enter sends, Shift+Enter starts a new line
              if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault()
                e.currentTarget.form?.requestSubmit()
              }
            }}
            maxLength={500}
            rows={2}
            required
            className="block max-h-40 w-full resize-none overflow-y-auto rounded-md border border-line bg-bg px-2 py-1.5 text-base leading-snug"
          />
        </div>
        <button type="submit" disabled={post.isPending || !text.trim() || !(fixedTo ?? to)} className="btn btn-sm btn-primary ml-auto">
          {post.isPending ? 'Sending…' : 'Send'}
        </button>
      </div>
      <p role="status" aria-live="polite" className="text-sm">
        {post.error ? <span className="text-loss">{errorText(post.error)}</span> : post.data ? `${post.data.reply.text}` : null}
      </p>
    </form>
  )
}
