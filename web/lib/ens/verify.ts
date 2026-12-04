// Copied from ens/src/verify.ts by `npm run sync:ens` in web/. Edit the original, then sync.
// What a bot name claims, checked from chain. Browser-safe: the ENS service
// (GET /bots/{label}/verify) and the web app run the same functions.
import { recoverTypedDataAddress, zeroAddress, type Address, type Hex, type PublicClient } from 'viem'
import { sepoliaAddresses as A } from './deployments/sepolia'
import { accountProofKey, accountsKey, consentTypedData, decodeAccountProof, decodeAccounts, parseErc7930List, SEPOLIA_CHAIN_ID } from './encoding'
import { fromDataUri, identityRegistry } from './erc8004'
import { readName } from './read'
import { ACCOUNTS_CHAIN_ID, agentRegistrationRecordKey, dataKeys, parseLabels, TEXT_KEYS } from './records'

/** A bot name as read through the Universal Resolver (shared/ens EnsBot). */
export type EnsBot = {
  label: string
  name: string
  address: Address
  status: 'alive' | 'dead'
  resolver: Address
  agent_id: string | null
  records: Record<string, string>
  data: Record<string, Hex>
}

export type VerifyCheck = { check: 'address' | 'ensip25' | 'ensip28' | 'ensip31' | 'status'; ok: boolean; detail: string }

/** Labels in an index record (degen-fleet on the project, degen-graveyard on graveyard.<project>). */
export async function readIndexLabels(client: PublicClient, name: string, key: string): Promise<string[]> {
  const r = await readName(client, name, [key])
  return parseLabels(r.texts[key])
}

/** One bot as any ENS client resolves it: two eth_calls through the Universal Resolver. Undefined if the name does not resolve. */
export async function readEnsBot(client: PublicClient, label: string, name: string, dead = false): Promise<EnsBot | undefined> {
  const first = await readName(client, name, TEXT_KEYS)
  if (first.resolver === zeroAddress || !first.address) return undefined
  const agentId = first.texts['degen-agent-id'] ?? null
  const second = await readName(client, name, agentId ? [agentRegistrationRecordKey(agentId)] : [], dataKeys(first.address))
  const records = { ...first.texts, ...second.texts }
  return {
    label,
    name,
    address: first.address,
    status: dead || records['degen-status'] === 'dead' ? 'dead' : 'alive',
    resolver: first.resolver,
    agent_id: agentId,
    records,
    data: second.data,
  }
}

/** Graveyard labels may carry -n<index> when the plain label was taken: the live label without it. */
export const liveLabelOf = (label: string) => label.replace(/-n\d+$/, '')

/** ENSIP-25: the agent-registration record is set and the ERC-8004 agent belongs to the bot. */
export async function checkEnsip25(client: PublicClient, bot: EnsBot, liveName?: string): Promise<VerifyCheck> {
  if (!bot.agent_id) return { check: 'ensip25', ok: false, detail: 'no degen-agent-id record' }
  const key = agentRegistrationRecordKey(bot.agent_id)
  if (!bot.records[key]) return { check: 'ensip25', ok: false, detail: `${key} is not set` }
  const id = BigInt(bot.agent_id)
  const [owner, uri] = await Promise.all([
    client.readContract({ ...identityRegistry, functionName: 'ownerOf', args: [id] }).catch(() => zeroAddress),
    client.readContract({ ...identityRegistry, functionName: 'tokenURI', args: [id] }).catch(() => ''),
  ])
  if (owner.toLowerCase() !== bot.address.toLowerCase())
    return { check: 'ensip25', ok: false, detail: `agent ${id} is owned by ${owner}, not by ${bot.address}` }
  const file = fromDataUri(uri) as { services?: { name?: string; endpoint?: string }[] } | undefined
  const names = (file?.services ?? []).filter((s) => s.name === 'ENS').map((s) => s.endpoint)
  const claims = names.includes(bot.name) || (liveName !== undefined && names.includes(liveName))
  return {
    check: 'ensip25',
    ok: true,
    detail: `agent ${id} in ERC-8004 ${A.erc8004IdentityRegistry} is owned by the bot and ${key} is set${claims ? '; its registration file names this bot' : ''}`,
  }
}

/** ENSIP-28: every listed account has an unexpired EIP-712 consent for this name. */
export async function checkEnsip28(bot: EnsBot, liveName?: string, now = BigInt(Math.floor(Date.now() / 1000))): Promise<VerifyCheck> {
  const listed = bot.data[accountsKey(ACCOUNTS_CHAIN_ID)]
  if (!listed) return { check: 'ensip28', ok: false, detail: `no ${accountsKey(ACCOUNTS_CHAIN_ID)} record` }
  let accounts: Address[]
  try {
    accounts = decodeAccounts(listed)
  } catch (err) {
    return { check: 'ensip28', ok: false, detail: err instanceof Error ? err.message : String(err) }
  }
  const signerFor = (name: string, account: Address, expiresAt: bigint, signature: Hex) =>
    recoverTypedDataAddress({ ...consentTypedData({ name, recordsChainId: SEPOLIA_CHAIN_ID, accountChainId: ACCOUNTS_CHAIN_ID, account, expiresAt }), signature })
  let good = 0
  let latest = 0n
  const notes: string[] = []
  for (const account of accounts) {
    const proof = bot.data[accountProofKey(ACCOUNTS_CHAIN_ID, account)]
    if (!proof) {
      notes.push(`${account}: no proof`)
      continue
    }
    const { expiresAt, signature } = decodeAccountProof(proof)
    if ((await signerFor(bot.name, account, expiresAt, signature)).toLowerCase() !== account.toLowerCase()) {
      const forLive = liveName !== undefined && (await signerFor(liveName, account, expiresAt, signature)).toLowerCase() === account.toLowerCase()
      notes.push(forLive ? `${account}: consent was given to ${liveName}, not to this name` : `${account}: signature does not match`)
      continue
    }
    if (expiresAt <= now) {
      notes.push(`${account}: consent expired`)
      continue
    }
    good++
    if (expiresAt > latest) latest = expiresAt
  }
  const ok = accounts.length > 0 && good === accounts.length
  const until = latest ? `, expires ${new Date(Number(latest) * 1000).toISOString().slice(0, 10)}` : ''
  return { check: 'ensip28', ok, detail: `${good} of ${accounts.length} accounts on chain ${ACCOUNTS_CHAIN_ID} verified${until}${notes.length ? `; ${notes.join('; ')}` : ''}` }
}

/** ENSIP-31: payment-preference parses as ERC-7930 entries. */
export function checkEnsip31(bot: EnsBot): VerifyCheck {
  const v = bot.data['payment-preference']
  if (!v) return { check: 'ensip31', ok: false, detail: 'no payment-preference record' }
  try {
    const entries = parseErc7930List(v)
    if (!entries.length) return { check: 'ensip31', ok: false, detail: 'payment-preference is empty' }
    const parts = entries.map((e) => (e.address ? `token ${e.address.toLowerCase()} on ${e.chainId}` : `native ETH on ${e.chainId}`))
    return { check: 'ensip31', ok: true, detail: `${entries.length} entries: ${parts.join(', ')}` }
  } catch (err) {
    return { check: 'ensip31', ok: false, detail: err instanceof Error ? err.message : String(err) }
  }
}

export const checkStatus = (bot: EnsBot): VerifyCheck => ({ check: 'status', ok: bot.status === 'alive', detail: bot.status })
