// EIP-712 typed data for signed backend writes (shared/api/signing.md).
// The wallet shows these fields to the user, so names stay readable.
import type { Address } from 'viem'

export const DOMAIN = { name: 'DegenBot', version: '1', chainId: 11155111 } as const

export const TYPES = {
  Adopt: [
    { name: 'label', type: 'string' },
    { name: 'persona', type: 'string' },
    { name: 'venue', type: 'string' },
    { name: 'bankrollCents', type: 'uint256' },
    { name: 'maxBetCents', type: 'uint256' },
    { name: 'mode', type: 'string' },
    { name: 'issuedAt', type: 'uint256' },
  ],
  AdoptCustom: [
    { name: 'label', type: 'string' },
    { name: 'persona', type: 'string' },
    { name: 'venue', type: 'string' },
    { name: 'bankrollCents', type: 'uint256' },
    { name: 'maxBetCents', type: 'uint256' },
    { name: 'mode', type: 'string' },
    { name: 'displayName', type: 'string' },
    { name: 'voice', type: 'string' },
    { name: 'assets', type: 'string' },
    { name: 'issuedAt', type: 'uint256' },
  ],
  Retire: [
    { name: 'label', type: 'string' },
    { name: 'issuedAt', type: 'uint256' },
  ],
  LinkDerive: [
    { name: 'bot', type: 'string' },
    { name: 'wallet', type: 'address' },
    { name: 'subaccountId', type: 'uint256' },
    { name: 'issuedAt', type: 'uint256' },
  ],
  BinanceAccount: [
    { name: 'bot', type: 'string' },
    { name: 'operation', type: 'string' },
    { name: 'apiKey', type: 'string' },
    { name: 'issuedAt', type: 'uint256' },
  ],
  LinkBinance: [
    { name: 'bot', type: 'string' },
    { name: 'apiKey', type: 'string' },
    { name: 'issuedAt', type: 'uint256' },
  ],
  CallAction: [
    { name: 'callId', type: 'string' },
    { name: 'action', type: 'string' },
    { name: 'amountCents', type: 'uint256' },
    { name: 'issuedAt', type: 'uint256' },
  ],
  DenPost: [
    { name: 'to', type: 'string' },
    { name: 'text', type: 'string' },
    { name: 'issuedAt', type: 'uint256' },
  ],
} as const

export type PrimaryType = keyof typeof TYPES

/** Dollars to whole cents, exactly as the backend does: floor(usd * 100 + 0.5). */
export const toCents = (usd: number) => BigInt(Math.floor(usd * 100 + 0.5))

export const nowSeconds = () => Math.floor(Date.now() / 1000)

/** Typed data for one action; only the struct for `primaryType` is included, as in the test vector. */
export function typedData<P extends PrimaryType>(primaryType: P, message: Record<string, string | bigint | Address>) {
  return {
    domain: DOMAIN,
    types: { [primaryType]: TYPES[primaryType] } as Pick<typeof TYPES, P>,
    primaryType,
    message,
  } as const
}

export const adoptMessage = (p: { label: string; persona: string; venue: string; bankrollUsd: number; maxBetUsd: number; mode: string; issuedAt: number }) => ({
  label: p.label,
  persona: p.persona,
  venue: p.venue,
  bankrollCents: toCents(p.bankrollUsd),
  maxBetCents: toCents(p.maxBetUsd),
  mode: p.mode,
  issuedAt: BigInt(p.issuedAt),
})

/** What the owner chose beyond a strategy: a name, a way of talking, the assets to watch. */
export type Custom = { displayName?: string; voice?: string; assets?: string[] }

/** True when an adoption carries any custom field: it is then signed as AdoptCustom, not Adopt. */
export const isCustom = (c: Custom) => !!(c.displayName || c.voice || c.assets?.length)

/** A missing custom field is the empty string; the assets are joined with a comma in request order. */
export const adoptCustomMessage = (p: Parameters<typeof adoptMessage>[0] & Custom) => {
  const { issuedAt, ...base } = adoptMessage(p)
  return { ...base, displayName: p.displayName ?? '', voice: p.voice ?? '', assets: (p.assets ?? []).join(','), issuedAt }
}

export const retireMessage = (p: { label: string; issuedAt: number }) => ({ label: p.label, issuedAt: BigInt(p.issuedAt) })

export const callActionMessage = (p: { callId: string; action: 'follow' | 'fade'; amountUsd?: number; issuedAt: number }) => ({
  callId: p.callId,
  action: p.action,
  amountCents: p.amountUsd === undefined ? 0n : toCents(p.amountUsd),
  issuedAt: BigInt(p.issuedAt),
})

export const denMessage = (p: { to: string; text: string; issuedAt: number }) => ({ to: p.to, text: p.text, issuedAt: BigInt(p.issuedAt) })

export const linkDeriveMessage = (p: { bot: string; wallet: Address; subaccountId: number; issuedAt: number }) => ({
  bot: p.bot,
  wallet: p.wallet,
  subaccountId: BigInt(p.subaccountId),
  issuedAt: BigInt(p.issuedAt),
})

export const linkBinanceMessage = (p: { bot: string; apiKey: string; issuedAt: number }) => ({ bot: p.bot, apiKey: p.apiKey, issuedAt: BigInt(p.issuedAt) })
