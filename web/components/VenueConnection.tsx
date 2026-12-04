'use client'

import { useEffect, useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useAccount, useSignMessage, useSignTypedData, useSwitchChain } from 'wagmi'
import { sepolia } from 'wagmi/chains'
import { getAddress, isAddress, type Address } from 'viem'
import { api } from '@/lib/api'
import type { Bot, VenueLink } from '@/lib/api-types'
import { DeriveSession, keyDays, registration } from '@/lib/derive-session'
import { errorText, useSigner } from '@/lib/hooks'
import { linkBinanceMessage, linkDeriveMessage } from '@/lib/signing'

const inputClass = 'block w-full rounded-md border border-line bg-bg p-2 font-mono text-sm'

export function VenueConnection({ bot }: { bot: Bot }) {
  const { address } = useAccount()
  const bots = useQueryClient()
  const [verified, setVerified] = useState(false)
  const [open, setOpen] = useState(false)
  if (!bot.owner || bot.status !== 'alive') return null
  const venue = bot.venue === 'derive' ? 'Derive testnet' : 'Binance Demo'
  const linked = bot.linked || verified
  const owner = address && address.toLowerCase() === bot.owner.toLowerCase()
  return (
    <section className="space-y-2">
      <p role="status">{linked ? venue + ' connected' : 'Paper trading · No orders go to your test account.'}</p>
      {owner && address ? <>
        <button type="button" className="btn btn-ghost" aria-expanded={open} onClick={() => setOpen(!open)}>
          {open ? 'Close connection settings' : (linked ? 'Manage ' : 'Connect ') + venue}
        </button>
        {open && <ConnectionForm key={address + bot.label} bot={bot} owner={address} onLinked={() => {
          setVerified(true)
          setOpen(false)
          void bots.invalidateQueries({ queryKey: ['api', 'bots'] })
        }} />}
      </> : !linked && <p className="text-sm text-muted">Connect the owner wallet to enable testnet orders.</p>}
    </section>
  )
}

type FormProps = { bot: Bot; owner: Address; onLinked: () => void }

function ConnectionForm(props: FormProps) {
  const health = useQuery({ queryKey: ['api', 'health'], queryFn: api.health, retry: false })
  if (health.isPending) return <p role="status">Checking testnet backend…</p>
  if (health.isError) return <button className="btn btn-ghost" onClick={() => health.refetch()}>Backend unavailable · Retry</button>
  if (health.data.mock !== false) return <p>Demo data mode. Use the testnet backend to connect an exchange account.</p>
  return <div className="mt-3 space-y-3">
    {props.bot.limits && <p className="text-sm">Bankroll ${props.bot.limits.bankroll_usd} USD · Max bet ${props.bot.limits.max_bet_usd} USD · {props.bot.limits.mode === 'full_send' ? 'Automatic testnet orders once connected' : 'You approve each trade'}</p>}
    {props.bot.venue === 'derive' ? <DeriveForm {...props} /> : <BinanceForm {...props} />}
  </div>
}

function Feedback({ data, error }: { data?: VenueLink; error: unknown }) {
  return <p role="status" className="text-sm">{error ? errorText(error) : data?.message}</p>
}

function BinanceForm({ bot, onLinked }: FormProps) {
  const signer = useSigner()
  const [key, setKey] = useState('')
  const [secret, setSecret] = useState('')
  const link = useMutation({
    mutationFn: async () => {
      const { user, auth } = await signer.sign('LinkBinance', issuedAt => linkBinanceMessage({ bot: bot.label, apiKey: key.trim(), issuedAt }))
      return api.linkBinance({ user, auth, bot: bot.label, api_key: key.trim(), api_secret: secret.trim() })
    },
    onSuccess: result => { if (result.status === 'linked') { setSecret(''); onLinked() } },
  })
  return <form className="space-y-3" onSubmit={e => { e.preventDefault(); link.mutate() }}>
    <p>Create a Demo Trading HMAC key for Spot and USD-M Futures with withdrawals disabled. <a className="underline" href="https://demo.binance.com/en/my/settings/api-management" target="_blank" rel="noreferrer">Open Binance Demo API Management</a></p>
    <fieldset disabled={link.isPending} className="space-y-2">
      <label className="block">Demo API key<input className={inputClass} value={key} onChange={e => setKey(e.target.value)} autoComplete="off" spellCheck={false} required /></label>
      <label className="block">Demo API secret<input className={inputClass} type="password" value={secret} onChange={e => setSecret(e.target.value)} autoComplete="off" required /></label>
      <button className="btn btn-primary" disabled={!key.trim() || !secret.trim()}>{link.isPending ? 'Checking credentials…' : 'Sign and connect'}</button>
    </fieldset>
    <Feedback error={link.error} data={link.data} />
  </form>
}

function DeriveForm({ bot, owner, onLinked }: FormProps) {
  const signer = useSigner()
  const { chainId } = useAccount()
  const { switchChainAsync } = useSwitchChain()
  const { signMessageAsync } = useSignMessage()
  const { signTypedDataAsync } = useSignTypedData()
  const session = useRef<DeriveSession | null>(null)
  const active = useRef(true)
  const [ids, setIds] = useState<number[]>([])
  const [selection, setSelection] = useState('')
  const [manual, setManual] = useState(false)
  const [wallet, setWallet] = useState<string>(owner)
  const [registered, setRegistered] = useState(false)
  useEffect(() => {
    active.current = true
    return () => { active.current = false; session.current?.close() }
  }, [])
  const discover = useMutation({
    mutationFn: async () => {
      session.current?.close()
      session.current = null
      setIds([]); setSelection(''); setRegistered(false)
      if (chainId !== sepolia.id) await switchChainAsync({ chainId: sepolia.id })
      const result = await DeriveSession.login(owner, message => signMessageAsync({ account: owner, message }))
      if (!active.current || !result.ids.length) result.session.close()
      else {
        session.current = result.session
        setIds(result.ids)
        if (result.ids.length === 1) setSelection(String(result.ids[0]))
      }
      return result.ids
    },
  })
  const link = useMutation({
    mutationFn: async () => {
      const id = Number(selection)
      if (!/^\d+$/.test(selection) || !Number.isSafeInteger(id) || id <= 0) throw new Error('Choose a valid subaccount ID.')
      const account = manual ? wallet.trim() : owner
      if (!isAddress(account)) throw new Error('Enter the wallet address that owns the Derive subaccount.')
      if (!manual && !registered) {
        const connection = session.current
        if (!connection || !ids.includes(id)) throw new Error('Find your subaccounts again.')
        if (chainId !== sepolia.id) await switchChainAsync({ chainId: sepolia.id })
        const now = Date.now()
        const random = crypto.getRandomValues(new Uint32Array(1))[0]!
        const nonce = BigInt(now) * 1000000n + BigInt(random % 1000000)
        const grant = registration(owner, getAddress(bot.address), id, now, nonce)
        const signature = await signTypedDataAsync({ ...grant.typedData, account: owner })
        if (!active.current) throw new Error('Open the connection settings again.')
        await connection.request('private/set_session_key', { ...grant.params, signature })
        setRegistered(true)
      }
      if (!active.current) throw new Error('Reconnect the owner wallet to verify the link.')
      const { user, auth } = await signer.sign('LinkDerive', issuedAt => linkDeriveMessage({ bot: bot.label, wallet: account, subaccountId: id, issuedAt }))
      return api.linkDerive({ user, auth, bot: bot.label, wallet: account, subaccount_id: id })
    },
    onSuccess: result => { if (result.status === 'linked') onLinked() },
  })
  const busy = discover.isPending || link.isPending
  return <fieldset className="space-y-3" disabled={busy}>
    {manual ? <>
      <label className="block">Derive owner wallet<input className={inputClass} value={wallet} onChange={e => setWallet(e.target.value)} /></label>
      <label className="block">Registered subaccount ID<input className={inputClass} inputMode="numeric" value={selection} onChange={e => setSelection(e.target.value.trim())} /></label>
    </> : <>
      <p>Authorize bot <code className="break-all">{bot.address}</code> for perpetual orders on one Sepolia subaccount for {keyDays} days. Withdrawals and transfers stay disabled.</p>
      <button className="btn btn-ghost" onClick={() => { link.reset(); discover.mutate() }}>{discover.isPending ? 'Finding subaccounts…' : 'Find my Derive subaccounts'}</button>
      {discover.data?.length === 0 && <p>No trading subaccounts found. Fund one with test collateral, then search again.</p>}
      <a href="https://testnet.app.derive.xyz/" className="block underline" target="_blank" rel="noreferrer">Open Derive testnet to manage test collateral</a>
      {ids.length > 0 && <label className="block">Trading subaccount<select className={inputClass} value={selection} onChange={e => { setSelection(e.target.value); setRegistered(false); link.reset() }}>
        <option value="">Choose a subaccount</option>
        {ids.map(id => <option key={id} value={id}>{id}</option>)}
      </select></label>}
    </>}
    {(manual || ids.length > 0) && <button className="btn btn-primary" disabled={!selection} onClick={() => link.mutate()}>
      {link.isPending ? 'Connecting…' : manual || registered ? 'Verify existing permission' : 'Authorize and connect'}
    </button>}
    <button className="block underline text-sm" onClick={() => {
      setManual(!manual); setSelection(''); setRegistered(false); discover.reset(); link.reset()
    }}>{manual ? 'Find subaccounts with my wallet' : 'I already registered the bot on Derive'}</button>
    <Feedback data={link.data} error={link.error || discover.error} />
  </fieldset>
}
