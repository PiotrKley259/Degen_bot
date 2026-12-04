'use client'

import { ConnectButton } from '@rainbow-me/rainbowkit'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import Link from 'next/link'
import { useState, type FormEvent } from 'react'
import { isAddress } from 'viem'
import { Avatar } from '@/components/Avatar'
import { Card } from '@/components/States'
import { api } from '@/lib/api'
import { ENUMS, type Bot, type Limits, type VenueLink } from '@/lib/api-types'
import { PROJECT } from '@/lib/config'
import { RESERVED_LABELS } from '@/lib/ens/records'
import { errorText, useDegens, useSigner } from '@/lib/hooks'
import { adoptMessage, linkBinanceMessage, linkDeriveMessage } from '@/lib/signing'

const LABEL = /^[a-z0-9]([a-z0-9-]{0,30}[a-z0-9])?$/

// What each strategy does, in plain words. The list of strategies comes from the schema.
const STRATEGY: Record<string, string> = {
  train: 'Buys whatever pumped the most today.',
  knife: 'Buys whatever fell the furthest from its recent high.',
  ath: 'Shorts fresh highs with small size.',
  moon: 'Buys a little on a schedule and never sells.',
  martingale: 'Doubles the bet after every loss. Will probably die.',
}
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
          Your degen gets its own ENS name under {PROJECT}, its own wallet and an ERC-8004 agent registration. It trades only the testnet bankroll you set here. Signing is free: no transaction, no gas.
        </p>
      </header>
      <ol className="space-y-8">
        <li>
          <AdoptForm onAdopted={setBot} done={bot} />
        </li>
        <li>{bot ? <LinkVenue bot={bot} /> : <StepTitle n={2} title="Link a venue" muted />}</li>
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
  const qc = useQueryClient()
  const { degens } = useDegens()
  const [label, setLabel] = useState('')
  const [persona, setPersona] = useState<string>(ENUMS.Persona[0])
  const [venue, setVenue] = useState<string>(ENUMS.Venue[0])
  const [bankroll, setBankroll] = useState('100')
  const [maxBet, setMaxBet] = useState('10')
  const [mode, setMode] = useState<string>(ENUMS.Mode[0])

  const taken = [...(degens?.live ?? []), ...(degens?.dead ?? [])].some((d) => d.label === label) || RESERVED_LABELS.has(label)
  const labelProblem = !label ? '' : !LABEL.test(label) ? 'Use 1 to 32 lowercase letters, digits or hyphens, not starting or ending with a hyphen.' : taken ? `${label}.${PROJECT} is taken.` : ''
  const b = Number(bankroll)
  const m = Number(maxBet)
  const moneyProblem = !(b > 0) ? 'Bankroll must be above 0.' : !(m > 0) ? 'Max bet must be above 0.' : m > b ? 'Max bet cannot exceed the bankroll.' : ''
  const houseExample = (key: string) => degens?.live.find((d) => d.persona.key === key && !d.owner)?.displayName

  const adopt = useMutation({
    mutationFn: async () => {
      const limits: Limits = { bankroll_usd: b, max_bet_usd: m, mode: mode as Limits['mode'] }
      const { user, auth } = await signer.sign('Adopt', (issuedAt) => adoptMessage({ label, persona, venue, bankrollUsd: b, maxBetUsd: m, mode, issuedAt }))
      return api.adopt({ user, auth, label, persona: persona as Bot['persona'], venue: venue as Bot['venue'], limits })
    },
    onSuccess: (res) => {
      onAdopted(res.bot)
      return qc.invalidateQueries({ queryKey: ['ens'] })
    },
  })

  function submit(e: FormEvent) {
    e.preventDefault()
    if (!labelProblem && !moneyProblem) adopt.mutate()
  }

  if (done)
    return (
      <div className="space-y-3">
        <StepTitle n={1} title="Adopted" />
        <Card className="flex items-center gap-4">
          <Avatar persona={done.persona} />
          <div>
            <p className="font-semibold">{done.display_name}</p>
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
      <StepTitle n={1} title="Choose and sign" />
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
        <legend className="text-sm font-medium">Personality and strategy</legend>
        <div className="mt-2 grid gap-2 sm:grid-cols-2">
          {ENUMS.Persona.map((p) => (
            <label key={p} className={`flex cursor-pointer gap-3 rounded-card border p-3 ${persona === p ? 'border-accent bg-panel-2' : 'border-line bg-panel'}`}>
              <input type="radio" name="persona" value={p} checked={persona === p} onChange={() => setPersona(p)} className="sr-only" />
              <Avatar persona={p} size={44} title="" />
              <span className="text-sm">
                <span className="font-medium">{p}</span>
                {houseExample(p) && <span className="text-muted">, like {houseExample(p)}</span>}
                <span className="block text-muted">{STRATEGY[p] ?? ''}</span>
              </span>
            </label>
          ))}
        </div>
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
        <button type="submit" disabled={!label || !!labelProblem || !!moneyProblem || adopt.isPending} className="rounded-md bg-accent px-4 py-2 font-semibold text-bg disabled:opacity-50">
          {adopt.isPending ? 'Signing and spawning (about a minute)…' : 'Sign and adopt'}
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

function LinkVenue({ bot }: { bot: Bot }) {
  const signer = useSigner()
  const [wallet, setWallet] = useState(signer.address ?? '')
  const [subaccount, setSubaccount] = useState('')
  const [apiKey, setApiKey] = useState('')
  const [apiSecret, setApiSecret] = useState('')
  const link = useMutation({
    mutationFn: async (): Promise<VenueLink> => {
      if (bot.venue === 'derive') {
        if (!isAddress(wallet)) throw new Error('Enter your Derive wallet address (0x…).')
        const id = Number(subaccount)
        if (!Number.isInteger(id) || id < 0) throw new Error('Enter your Derive subaccount id (a whole number).')
        const { user, auth } = await signer.sign('LinkDerive', (issuedAt) => linkDeriveMessage({ bot: bot.label, wallet, subaccountId: id, issuedAt }))
        return api.linkDerive({ user, auth, bot: bot.label, wallet, subaccount_id: id })
      }
      if (!apiKey.trim() || !apiSecret.trim()) throw new Error('Enter the API key and secret.')
      const { user, auth } = await signer.sign('LinkBinance', (issuedAt) => linkBinanceMessage({ bot: bot.label, apiKey: apiKey.trim(), issuedAt }))
      return api.linkBinance({ user, auth, bot: bot.label, api_key: apiKey.trim(), api_secret: apiSecret.trim() })
    },
  })
  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault()
        link.mutate()
      }}
    >
      <StepTitle n={2} title={`Link ${bot.venue === 'derive' ? 'Derive testnet' : 'Binance testnet'}`} />
      {bot.venue === 'derive' ? (
        <>
          <p className="text-sm text-muted">
            In the Derive testnet app, add this bot wallet as a session key with trade scope on one of your subaccounts:{' '}
            <code className="break-all rounded bg-panel-2 px-1 font-mono text-text">{bot.address}</code>. It can trade and cannot withdraw. Then enter the wallet and subaccount below.
          </p>
          <div className="grid gap-4 sm:grid-cols-[2fr_1fr]">
            <div>
              <label htmlFor="wallet" className="block text-sm font-medium">
                Derive wallet
              </label>
              <input id="wallet" value={wallet} onChange={(e) => setWallet(e.target.value.trim())} spellCheck={false} className="mt-1 w-full rounded-md border border-line bg-bg px-3 py-2 font-mono text-sm" />
            </div>
            <div>
              <label htmlFor="sub" className="block text-sm font-medium">
                Subaccount id
              </label>
              <input id="sub" inputMode="numeric" value={subaccount} onChange={(e) => setSubaccount(e.target.value.trim())} className="mt-1 w-full rounded-md border border-line bg-bg px-3 py-2 font-mono text-sm" />
            </div>
          </div>
        </>
      ) : (
        <>
          <p className="text-sm text-muted">
            Create an API key on the Binance Spot testnet with trading on and withdrawals off. Testnet keys only. The key is signed with your wallet; the secret goes only to our backend.
          </p>
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="apikey" className="block text-sm font-medium">
                API key
              </label>
              <input id="apikey" value={apiKey} onChange={(e) => setApiKey(e.target.value)} autoComplete="off" spellCheck={false} className="mt-1 w-full rounded-md border border-line bg-bg px-3 py-2 font-mono text-sm" />
            </div>
            <div>
              <label htmlFor="apisecret" className="block text-sm font-medium">
                API secret
              </label>
              <input id="apisecret" type="password" value={apiSecret} onChange={(e) => setApiSecret(e.target.value)} autoComplete="off" className="mt-1 w-full rounded-md border border-line bg-bg px-3 py-2 font-mono text-sm" />
            </div>
          </div>
        </>
      )}
      <button type="submit" disabled={link.isPending || !signer.address} className="rounded-md bg-accent px-4 py-2 font-semibold text-bg disabled:opacity-50">
        {link.isPending ? 'Checking…' : 'Sign and link'}
      </button>
      <p role="status" aria-live="polite" className="text-sm">
        {link.error ? (
          <span className="text-loss">{errorText(link.error)}</span>
        ) : link.data ? (
          <span className={link.data.status === 'linked' ? 'text-gain' : link.data.status === 'rejected' ? 'text-loss' : ''}>
            {link.data.status}: {link.data.message}
          </span>
        ) : null}
      </p>
      {link.data?.status === 'linked' && (
        <Link href={`/bot/${bot.label}`} className="inline-block rounded-md border border-line px-4 py-2">
          Go to {bot.display_name}
        </Link>
      )}
    </form>
  )
}
