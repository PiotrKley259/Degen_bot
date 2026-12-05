'use client'

import { ConnectButton } from '@rainbow-me/rainbowkit'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import Link from 'next/link'
import { plainName } from '@/lib/degens'
import { useState, type FormEvent } from 'react'
import { VenueConnection } from '@/components/VenueConnection'
import { Avatar } from '@/components/Avatar'
import { Card } from '@/components/States'
import { useDevice } from '@/lib/device'
import { api } from '@/lib/api'
import { ENUMS, type AdoptRequest, type Bot, type Limits } from '@/lib/api-types'
import { PROJECT } from '@/lib/config'
import { RESERVED_LABELS } from '@/lib/ens/records'
import { errorText, useDegens, useOptions, useSigner } from '@/lib/hooks'
import { adoptCustomMessage, adoptMessage, isCustom } from '@/lib/signing'

const LABEL = /^[a-z0-9]([a-z0-9-]{0,30}[a-z0-9])?$/

const MODE: Record<string, string> = {
  ask_first: 'Ask me before each trade',
  full_send: 'Trade on its own within the limits',
}

export default function AdoptPage() {
  const [bot, setBot] = useState<Bot | null>(null)
  return (
    <div className="mx-auto max-w-3xl space-y-8">
      <header className="space-y-2">
        <h1 className="text-3xl font-bold tracking-tight">Adopt a degen</h1>
        <p className="text-muted">
          Your degen gets its own ENS name under {PROJECT}, its own wallet and an ERC-8004 agent registration. It starts with paper trades. Connect a test account when you want it to place orders within your limits. Signing is free: no transaction, no gas.
        </p>
      </header>
      <ol className="space-y-8">
        <li>
          <AdoptForm onAdopted={setBot} done={bot} />
        </li>
        <li>{bot ? <VenueConnection key={bot.label} bot={bot} /> : <StepTitle n={2} title="Optional test account" muted />}</li>
      </ol>
    </div>
  )
}

function StepTitle({ n, title, muted = false }: { n: number; title: string; muted?: boolean }) {
  return (
    <h2 className={`text-lg font-semibold ${muted ? 'text-muted' : ''}`}>
      <span className="mr-2 inline-grid size-7 place-items-center rounded-full border border-line text-sm">{n}</span>
      {title}
    </h2>
  )
}

function AdoptForm({ onAdopted, done }: { onAdopted: (b: Bot) => void; done: Bot | null }) {
  const signer = useSigner()
  const device = useDevice()
  const qc = useQueryClient()
  const { degens } = useDegens()
  const [label, setLabel] = useState('')
  const [persona, setPersona] = useState<string>(ENUMS.Persona[0])
  const [venue, setVenue] = useState<string>(ENUMS.Venue[0])
  const [bankroll, setBankroll] = useState('100')
  const [maxBet, setMaxBet] = useState('10')
  const [mode, setMode] = useState<string>(ENUMS.Mode[0])
  // what the backend offers right now; without it the form falls back to the schema's lists and no custom fields
  const options = useOptions()
  const [displayName, setDisplayName] = useState('')
  const [voice, setVoice] = useState('')
  const [picked, setPicked] = useState<string[]>([])
  const personas = options.data?.personas ?? (options.isError ? ENUMS.Persona.map((key) => ({ key, name: key, summary: '' })) : [])
  const caps = options.data?.limits
  const listed = options.data?.venues.find((v) => v.venue === venue)?.assets ?? []
  const assets = picked.filter((a) => listed.includes(a))
  const chosen = personas.some((p) => p.key === persona) ? persona : (personas[0]?.key ?? '')
  const custom = { displayName: displayName.trim() || undefined, voice: voice.trim() || undefined, assets: assets.length ? assets : undefined }

  const taken = [...(degens?.live ?? []), ...(degens?.dead ?? [])].some((d) => d.label === label) || RESERVED_LABELS.has(label)
  const labelProblem = !label ? '' : !LABEL.test(label) ? 'Use 1 to 32 lowercase letters, digits or hyphens, not starting or ending with a hyphen.' : taken ? `${label}.${PROJECT} is taken.` : ''
  const b = Number(bankroll)
  const m = Number(maxBet)
  const moneyProblem = !(b > 0) ? 'Bankroll must be above 0.' : !(m > 0) ? 'Max bet must be above 0.' : m > b ? 'Max bet cannot exceed the bankroll.' : ''
  const houseExample = (key: string) => degens?.live.find((d) => d.persona.key === key && !d.owner)?.displayName

  const adopt = useMutation({
    mutationFn: async () => {
      const limits: Limits = { bankroll_usd: b, max_bet_usd: m, mode: mode as Limits['mode'] }
      const input = {
        label,
        persona: chosen as Bot['persona'],
        venue: venue as Bot['venue'],
        limits,
        ...(custom.displayName ? { display_name: custom.displayName } : {}),
        ...(custom.voice ? { voice: custom.voice } : {}),
        ...(custom.assets ? { assets: custom.assets as AdoptRequest['assets'] } : {}),
      }
      if (device.supported) return device.run('adopt', input)
      const base = { label, persona: chosen, venue, bankrollUsd: b, maxBetUsd: m, mode }
      const signed = isCustom(custom)
        ? await signer.sign('AdoptCustom', (issuedAt) => adoptCustomMessage({ ...base, ...custom, issuedAt }))
        : await signer.sign('Adopt', (issuedAt) => adoptMessage({ ...base, issuedAt }))
      return api.adopt({ ...input, ...signed })
    },
    onSuccess: (res) => {
      onAdopted(res.bot)
      return Promise.all([qc.invalidateQueries({ queryKey: ['ens'] }), qc.invalidateQueries({ queryKey: ['api', 'bots'] })])
    },
  })

  function submit(e: FormEvent) {
    e.preventDefault()
    if (chosen && !labelProblem && !moneyProblem) adopt.mutate()
  }

  if (done)
    return (
      <div className="space-y-3">
        <StepTitle n={1} title="Adopted" />
        <Card className="flex items-center gap-4">
          <Avatar persona={done.persona} />
          <div>
            <p className="font-semibold">{plainName(done.display_name, done.label, true)}</p>
            <Link href={`/bot/${done.label}`} className="font-mono text-sm underline">
              {done.name}
            </Link>
            <p className="text-sm text-muted">Bot wallet {done.address}</p>
          </div>
        </Card>
      </div>
    )

  return (
    <form onSubmit={submit} className="space-y-5" noValidate>
      <StepTitle n={1} title="Choose your degen" />
      <div>
        <label htmlFor="label" className="block text-sm font-medium">
          Name
        </label>
        <div className="mt-1 flex items-center rounded-md border border-line bg-bg focus-within:outline-2 focus-within:outline-accent">
          <input
            id="label"
            value={label}
            onChange={(e) => setLabel(e.target.value.toLowerCase().trim())}
            autoComplete="off"
            spellCheck={false}
            required
            aria-describedby="label-help"
            aria-invalid={!!labelProblem}
            className="min-w-0 flex-1 bg-transparent px-3 py-2 font-mono outline-none"
          />
          <span className="pr-3 font-mono text-muted">.{PROJECT}</span>
        </div>
        <p id="label-help" className={`mt-1 text-sm ${labelProblem ? 'text-loss' : 'text-muted'}`}>
          {labelProblem || 'This becomes the ENS name of your degen.'}
        </p>
      </div>

      <fieldset>
        <legend className="text-sm font-medium">Strategy</legend>
        {personas.length === 0 ? (
          <p role="status" className="mt-2 text-sm text-muted">
            Asking the backend which strategies are open…
          </p>
        ) : (
          <div className="mt-2 grid gap-2 sm:grid-cols-2">
            {personas.map((p) => (
              <label key={p.key} className={`flex cursor-pointer gap-3 rounded-card border p-3 has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-ink ${chosen === p.key ? 'border-accent bg-panel-2' : 'border-line bg-panel'}`}>
                <input type="radio" name="persona" value={p.key} checked={chosen === p.key} onChange={() => setPersona(p.key)} className="sr-only" />
                <Avatar persona={p.key} size={44} title="" />
                <span className="text-sm">
                  <span className="font-medium">{p.key}</span>
                  {houseExample(p.key) && <span className="text-muted">, like {houseExample(p.key)}</span>}
                  <span className="block text-muted">{p.summary}</span>
                </span>
              </label>
            ))}
          </div>
        )}
      </fieldset>

      <fieldset>
        <legend className="text-sm font-medium">Venue</legend>
        <div className="mt-2 flex gap-4">
          {ENUMS.Venue.map((v) => (
            <label key={v} className="flex items-center gap-2">
              <input type="radio" name="venue" value={v} checked={venue === v} onChange={() => setVenue(v)} className="size-4 accent-[var(--color-accent)]" />
              {v === 'derive' ? 'Derive testnet' : v === 'binance' ? 'Binance testnet' : v}
            </label>
          ))}
        </div>
      </fieldset>

      {caps && (
        <fieldset className="space-y-4 rounded-card border border-line bg-panel p-4">
          {/* floated, so it lies inside the white box instead of on its border */}
          <legend className="float-left w-full text-sm font-medium">Its own personality (optional)</legend>
          <div className="clear-both">
            <label htmlFor="display-name" className="block text-sm font-medium">
              Name on the floor
            </label>
            <input
              id="display-name"
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value.slice(0, caps.display_name_max))}
              maxLength={caps.display_name_max}
              autoComplete="off"
              aria-describedby="display-name-help"
              className="mt-1 w-full rounded-md border border-line bg-bg px-3 py-2"
            />
            <p id="display-name-help" className="mt-1 text-sm text-muted">
              Up to {caps.display_name_max} characters. Empty: it goes by its ENS name.
            </p>
          </div>
          <div>
            <label htmlFor="voice" className="block text-sm font-medium">
              How it talks
            </label>
            <textarea
              id="voice"
              value={voice}
              onChange={(e) => setVoice(e.target.value.slice(0, caps.voice_max))}
              maxLength={caps.voice_max}
              rows={3}
              placeholder="A retired sea captain who trusts nobody and rounds every price to the nearest ten."
              aria-describedby="voice-help"
              className="mt-1 w-full rounded-md border border-line bg-bg px-3 py-2"
            />
            <p id="voice-help" className="mt-1 flex flex-wrap justify-between gap-x-4 text-sm text-muted">
              <span>Describe the character in a sentence or two. House rules still apply: no slurs, no sexual content, no promises of profit. Empty: the strategy&apos;s own voice.</span>
              <span className="font-mono">
                {voice.length}/{caps.voice_max}
              </span>
            </p>
          </div>
          <fieldset>
            <legend className="text-sm font-medium">What it watches</legend>
            {listed.length === 0 ? (
              <p className="mt-1 text-sm text-muted" role="status">
                The list for this venue is not loaded yet; it usually takes a minute after the backend restarts and appears here by itself. Adopt now and your degen watches everything the venue offers.
              </p>
            ) : (
              <>
                <div className="mt-2 flex flex-wrap gap-2">
                  {listed.map((a) => {
                    const on = assets.includes(a)
                    const full = !on && assets.length >= caps.assets_max
                    return (
                      <label
                        key={a}
                        className={`flex min-h-11 cursor-pointer items-center gap-2 rounded-full border px-3.5 font-mono text-sm has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-ink ${on ? 'border-accent bg-accent text-accent-ink' : 'border-line bg-bg'} ${full ? 'cursor-not-allowed opacity-45' : ''}`}
                      >
                        <input
                          type="checkbox"
                          className="sr-only"
                          checked={on}
                          disabled={full}
                          onChange={() => setPicked(on ? assets.filter((x) => x !== a) : [...assets, a])}
                        />
                        {a}
                      </label>
                    )
                  })}
                </div>
                <p className="mt-1 text-sm text-muted" role="status">
                  {assets.length === 0 ? `Pick up to ${caps.assets_max}. None picked: it watches all of them.` : `${assets.length} of ${caps.assets_max} picked.`}
                </p>
              </>
            )}
          </fieldset>
        </fieldset>
      )}

      <div className="grid gap-4 sm:grid-cols-3">
        <div>
          <label htmlFor="bankroll" className="block text-sm font-medium">
            Bankroll (USD)
          </label>
          <input id="bankroll" inputMode="decimal" value={bankroll} onChange={(e) => setBankroll(e.target.value)} className="mt-1 w-full rounded-md border border-line bg-bg px-3 py-2 font-mono" />
        </div>
        <div>
          <label htmlFor="maxbet" className="block text-sm font-medium">
            Max bet (USD)
          </label>
          <input id="maxbet" inputMode="decimal" value={maxBet} onChange={(e) => setMaxBet(e.target.value)} className="mt-1 w-full rounded-md border border-line bg-bg px-3 py-2 font-mono" />
        </div>
        <div>
          <label htmlFor="mode" className="block text-sm font-medium">
            Mode
          </label>
          <select id="mode" value={mode} onChange={(e) => setMode(e.target.value)} className="mt-1 w-full rounded-md border border-line bg-bg px-3 py-2">
            {ENUMS.Mode.map((m) => (
              <option key={m} value={m}>
                {MODE[m] ?? m}
              </option>
            ))}
          </select>
        </div>
      </div>
      {moneyProblem && <p className="text-sm text-loss">{moneyProblem}</p>}

      {signer.address ? (
        <button type="submit" disabled={!label || !chosen || !!labelProblem || !!moneyProblem || adopt.isPending} className="btn btn-primary">
          {adopt.isPending ? 'Adopting (about a minute)…' : 'Adopt degen'}
        </button>
      ) : (
        <div className="flex items-center gap-3">
          <ConnectButton />
          <span className="text-sm text-muted">Connect a wallet to adopt.</span>
        </div>
      )}
      <p role="status" aria-live="polite" className="text-sm">
        {adopt.error ? <span className="text-loss">{errorText(adopt.error)}</span> : adopt.isPending ? 'Registering the ENS name and agent on Sepolia. Keep this page open.' : null}
      </p>
    </form>
  )
}
