// The fleet as the browser sees it: labels from the ENS index records, each
// bot read through the Universal Resolver, and the same ENSIP checks the ENS
// service runs (lib/ens is a copy of ens/src).
import { zeroAddress, type PublicClient } from 'viem'
import { PROJECT } from './config'
import { accountsKey, decodeAccounts } from './ens/encoding'
import { identityRegistry } from './ens/erc8004'
import { ACCOUNTS_CHAIN_ID, FLEET_INDEX_KEY, GRAVEYARD_INDEX_KEY } from './ens/records'
import { checkEnsip25, checkEnsip28, checkEnsip31, checkStatus, liveLabelOf, readEnsBot, readIndexLabels, type EnsBot, type VerifyCheck } from './ens/verify'

export type { EnsBot, VerifyCheck }

export const nameOf = (label: string) => `${label}.${PROJECT}`
export const graveNameOf = (label: string) => `${label}.graveyard.${PROJECT}`

export async function readFleet(client: PublicClient): Promise<{ live: EnsBot[]; dead: EnsBot[] }> {
  const [liveLabels, deadLabels] = await Promise.all([
    readIndexLabels(client, PROJECT, FLEET_INDEX_KEY),
    readIndexLabels(client, `graveyard.${PROJECT}`, GRAVEYARD_INDEX_KEY),
  ])
  const [live, dead] = await Promise.all([
    Promise.all(liveLabels.map((l) => readEnsBot(client, l, nameOf(l)))),
    Promise.all(deadLabels.map((l) => readEnsBot(client, l, graveNameOf(l), true))),
  ])
  return { live: live.filter((b): b is EnsBot => !!b), dead: dead.filter((b): b is EnsBot => !!b) }
}

/** A bot by label: live name first, then the graveyard. */
export async function readBot(client: PublicClient, label: string): Promise<EnsBot | undefined> {
  return (await readEnsBot(client, label, nameOf(label))) ?? (await readEnsBot(client, label, graveNameOf(label), true))
}

/**
 * The ENS service's checks, run in the browser. The browser holds no bot keys,
 * so the address check compares the address record with the ERC-8004 owner and
 * the ENSIP-28 account instead of re-deriving the key.
 */
export async function verifyInBrowser(client: PublicClient, bot: EnsBot): Promise<{ verified: boolean; checks: VerifyCheck[] }> {
  const liveName = bot.status === 'dead' ? nameOf(liveLabelOf(bot.label)) : undefined
  const checks = [
    await checkAddress(client, bot),
    await checkEnsip25(client, bot, liveName),
    await checkEnsip28(bot, liveName),
    checkEnsip31(bot),
    checkStatus(bot),
  ]
  return { verified: checks.every((c) => c.ok), checks }
}

async function checkAddress(client: PublicClient, bot: EnsBot): Promise<VerifyCheck> {
  const listed = bot.data[accountsKey(ACCOUNTS_CHAIN_ID)]
  const accounts = listed ? safe(() => decodeAccounts(listed)) ?? [] : []
  const owner = bot.agent_id
    ? await client.readContract({ ...identityRegistry, functionName: 'ownerOf', args: [BigInt(bot.agent_id)] }).catch(() => zeroAddress)
    : zeroAddress
  const same = (a: string) => a.toLowerCase() === bot.address.toLowerCase()
  const ok = accounts.some(same) && same(owner)
  return {
    check: 'address',
    ok,
    detail: ok ? `address record ${bot.address} is the ERC-8004 owner and the listed trading account` : `address record ${bot.address}; agent owner ${owner}; listed accounts ${accounts.join(', ') || 'none'}`,
  }
}

function safe<T>(f: () => T): T | undefined {
  try {
    return f()
  } catch {
    return undefined
  }
}
