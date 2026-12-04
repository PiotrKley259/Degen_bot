// The fleet on ENS: spawn, list, write, retire, share an inbox, verify.
//
// Everything is read from chain; nothing about the fleet is configured in code.
// Each operation is idempotent: it reads the current state and sends only what
// is missing, so a call that failed halfway can simply be repeated.
import {
  formatEther,
  getAddress,
  parseEther,
  recoverTypedDataAddress,
  zeroAddress,
  type Address,
  type Hex,
  type PrivateKeyAccount,
  type HDAccount,
} from 'viem'
import { publicClient, send, sendBurst, withLock, type BurstItem } from './chain'
import { config } from './config'
import { sepoliaAddresses as A, userRegistryImplAbi } from './deployments/sepolia'
import {
  accountProofKey,
  accountsKey,
  consentTypedData,
  decodeAccountProof,
  decodeAccounts,
  parseErc7930List,
  SEPOLIA_CHAIN_ID,
} from './encoding'
import { agentIdFromReceipt, fromDataUri, identityRegistry, registrationFile, toDataUri } from './erc8004'
import { hasCode, ownedResolverSalt, predictProxy, resolverDeployCall, userRegistryDeployCall, userRegistrySalt } from './factory'
import { botAccount, ownerAccount } from './keys'
import { labelId, readEntry, readName } from './read'
import {
  ACCOUNTS_CHAIN_ID,
  agentRegistrationRecordKey,
  agentTexts,
  CONSENT_LIFETIME_S,
  dataKeys,
  FLEET_INDEX_KEY,
  GRAVEYARD_INDEX_KEY,
  parseLabels,
  RESERVED_LABELS,
  spawnData,
  spawnTexts,
  TEXT_KEYS,
  WRITABLE_KEYS,
  type WritableKey,
} from './records'
import {
  canWriteText,
  grantTextKeyCall,
  linkToNodeCall,
  multicallCall,
  readText,
  revokeTextKeyCall,
  setDataCall,
  setEthAddressCall,
  setTextCall,
} from './resolver'
import { ALL_ROLES } from './roles'
import { StateFile } from './state'

/** An error with an HTTP status and a stable code (shared/api/error.schema.json). */
export class ApiError extends Error {
  constructor(
    readonly status: 400 | 403 | 404 | 409 | 502 | 503,
    readonly code: string,
    message: string,
  ) {
    super(message)
  }
}

export type SpawnRequest = {
  label: string
  index: number
  persona: string
  venue: string
  display_name: string
  owner?: string | null
  parent?: string | null
  context: string
  a2a_url: string
}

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

type Infra = {
  project: string
  parentResolver: Address
  fleet: Address
  graveyard: Address | null
  expiry: bigint
}

/** Gas money for a bot key: topped up to FUND when it falls under MIN. */
const BOT_MIN_BALANCE = parseEther('0.0005')
const BOT_FUND = parseEther('0.002')
const INBOX_MAX_NOTES = 5
const LIST_TTL_MS = 10_000

type Log = (line: string) => void
type BotKey = HDAccount | PrivateKeyAccount

export class Fleet {
  private readonly client = publicClient()
  private readonly state: StateFile
  private readonly log: Log
  private infraCache?: { at: number; value: Infra }
  private listCache?: { at: number; value: Promise<{ project: string; bots: EnsBot[] }> }

  constructor(opts: { log?: Log; state?: StateFile } = {}) {
    this.log = opts.log ?? ((line) => console.log(line))
    this.state = opts.state ?? new StateFile()
  }

  // ---------------------------------------------------------------- names

  get project() {
    return config.projectName()
  }
  nameOf = (label: string) => `${label}.${this.project}`
  graveNameOf = (label: string) => `${label}.graveyard.${this.project}`
  private get graveyardName() {
    return `graveyard.${this.project}`
  }

  private operator() {
    try {
      return ownerAccount()
    } catch (err) {
      throw new ApiError(503, 'not_ready', `operator key: ${err instanceof Error ? err.message : String(err)}`)
    }
  }

  /** The project name's resolver and registries, from the .eth registry. */
  async infra(fresh = false): Promise<Infra> {
    if (!fresh && this.infraCache && Date.now() - this.infraCache.at < 60_000) return this.infraCache.value
    const project = this.project
    const [label, tld] = project.split('.')
    if (!label || tld !== 'eth') throw new ApiError(503, 'not_ready', `ENS_PROJECT_NAME must be <label>.eth, got ${project}`)
    const entry = await readEntry(this.client, A.ethRegistry, label)
    if (entry.status !== 'REGISTERED' || entry.subregistry === zeroAddress || entry.resolver === zeroAddress)
      throw new ApiError(503, 'not_ready', `${project} is not set up on Sepolia; run npm run setup in ens/`)
    const graveyard = await this.client.readContract({ address: entry.subregistry, abi: userRegistryImplAbi, functionName: 'getSubregistry', args: ['graveyard'] })
    const value: Infra = {
      project,
      parentResolver: entry.resolver,
      fleet: entry.subregistry,
      graveyard: graveyard === zeroAddress ? null : graveyard,
      expiry: entry.expiry,
    }
    this.infraCache = { at: Date.now(), value }
    return value
  }

  /** Where bot key N's resolver lives (deployed by the operator, salt per bot address). */
  private resolverOf(bot: Address) {
    return predictProxy(this.client, config.wallet(), ownedResolverSalt(bot, 0n))
  }

  async liveLabels(infra?: Infra): Promise<string[]> {
    const i = infra ?? (await this.infra())
    return parseLabels(await readText(this.client, i.parentResolver, i.project, FLEET_INDEX_KEY))
  }

  async graveLabels(infra?: Infra): Promise<string[]> {
    const i = infra ?? (await this.infra())
    if (!i.graveyard) return []
    return parseLabels(await readText(this.client, i.parentResolver, this.graveyardName, GRAVEYARD_INDEX_KEY))
  }

  // ---------------------------------------------------------------- GET /bots

  /** Live bots from degen-fleet, then retired ones from degen-graveyard. Cached for a few seconds. */
  list(): Promise<{ project: string; bots: EnsBot[] }> {
    if (this.listCache && Date.now() - this.listCache.at < LIST_TTL_MS) return this.listCache.value
    const value = this.readFleet()
    this.listCache = { at: Date.now(), value }
    value.catch(() => (this.listCache = undefined))
    return value
  }

  private invalidate() {
    this.listCache = undefined
  }

  private async readFleet() {
    const infra = await this.infra()
    const [live, dead] = await Promise.all([this.liveLabels(infra), this.graveLabels(infra)])
    const targets = [
      ...live.map((label) => ({ label, name: this.nameOf(label), dead: false })),
      ...dead.map((label) => ({ label, name: this.graveNameOf(label), dead: true })),
    ]
    const bots: EnsBot[] = []
    for (let i = 0; i < targets.length; i += 6) {
      const chunk = await Promise.all(targets.slice(i, i + 6).map((t) => this.readBot(t.label, t.name, t.dead)))
      for (const b of chunk) if (b) bots.push(b)
    }
    return { project: infra.project, bots }
  }

  /** One bot as any ENS client resolves it: two eth_calls through the Universal Resolver. */
  async readBot(label: string, name: string, dead = false): Promise<EnsBot | undefined> {
    const first = await readName(this.client, name, TEXT_KEYS)
    if (first.resolver === zeroAddress || !first.address) {
      this.log(`  ${name} is listed but does not resolve; skipped`)
      return undefined
    }
    const agentId = first.texts['degen-agent-id'] ?? null
    const second = await readName(this.client, name, agentId ? [agentRegistrationRecordKey(agentId)] : [], dataKeys(first.address))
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

  // ---------------------------------------------------------------- POST /bots

  /** Register <label>.<project> for bot key N with the full record set. 201 when anything was sent, 200 when it already existed. */
  async spawn(req: SpawnRequest): Promise<{ created: boolean; body: { label: string; name: string; address: Address; index: number; agent_id: string | null; tx_hashes: Hex[] } }> {
    const label = req.label
    if (RESERVED_LABELS.has(label)) throw new ApiError(400, 'invalid_request', `${label} is reserved`)
    return withLock('fleet', () => this.doSpawn(req))
  }

  private async doSpawn(req: SpawnRequest) {
    const { label, index } = req
    const infra = await this.infra(true)
    const op = this.operator()
    const bot = botAccount(index)
    const name = this.nameOf(label)
    const log = (line: string) => this.log(`[spawn ${label}]${line}`)

    const entry = await readEntry(this.client, infra.fleet, label)
    const registered = entry.status === 'REGISTERED' && entry.expiry * 1000n > BigInt(Date.now())
    if (registered && entry.owner.toLowerCase() !== bot.address.toLowerCase())
      throw new ApiError(409, 'label_taken', `${name} belongs to ${entry.owner}, not to bot key ${index}`)
    const resolver = await this.resolverOf(bot.address)
    const resolverLive = await hasCode(this.client, resolver)
    if (resolverLive) {
      const idx = await readText(this.client, resolver, name, 'degen-index')
      if (idx !== String(index)) throw new ApiError(409, 'index_taken', `bot key ${index} already serves another name (resolver ${resolver})`)
    }
    if (registered && entry.resolver.toLowerCase() !== resolver.toLowerCase())
      throw new ApiError(409, 'label_taken', `${name} points to resolver ${entry.resolver}, not to bot key ${index}'s resolver`)

    const txs: Hex[] = []
    const owner = req.owner ? getAddress(req.owner) : null
    const gen = req.parent ? await this.generationOf(req.parent) : 0
    const webUrl = config.webUrl()

    // Block 1 (operator): gas for the bot, its resolver with every record, its subname.
    const burst1: BurstItem[] = []
    const balance = await this.client.getBalance({ address: bot.address })
    if (balance < BOT_MIN_BALANCE) burst1.push({ transfer: { to: bot.address, value: BOT_FUND }, what: `fund bot key ${index} with ${formatEther(BOT_FUND)} ETH` })
    if (!resolverLive) {
      const expiresAt = BigInt(Math.floor(Date.now() / 1000)) + CONSENT_LIFETIME_S
      const signature = await bot.signTypedData(
        consentTypedData({ name, recordsChainId: SEPOLIA_CHAIN_ID, accountChainId: ACCOUNTS_CHAIN_ID, account: bot.address, expiresAt }),
      )
      const texts = spawnTexts({
        label,
        displayName: req.display_name,
        persona: req.persona,
        venue: req.venue,
        index,
        owner,
        parent: req.parent ?? null,
        gen,
        context: req.context,
        a2aUrl: req.a2a_url,
        webUrl,
      })
      const calls = [
        setEthAddressCall(name, bot.address),
        ...Object.entries(texts).map(([k, v]) => setTextCall(name, k, v)),
        ...Object.entries(spawnData(bot.address, expiresAt, signature)).map(([k, v]) => setDataCall(name, k, v)),
      ]
      const call = resolverDeployCall(ownedResolverSalt(bot.address, 0n), [{ account: op.address, roleBitmap: ALL_ROLES }], calls)
      const { result } = await this.client.simulateContract({ account: op, ...call })
      if (result.toLowerCase() !== resolver.toLowerCase()) throw new ApiError(502, 'chain_error', `factory would deploy to ${result}, expected ${resolver}`)
      burst1.push({ call, what: `deploy resolver ${resolver} for ${name}` })
    }
    if (!registered)
      burst1.push({
        call: { address: infra.fleet, abi: userRegistryImplAbi, functionName: 'register', args: [label, bot.address, zeroAddress, resolver, 0n, infra.expiry] },
        what: `register ${name}`,
      })
    txs.push(...(await sendBurst(op, burst1, log)))

    // Block 2 (bot): register in ERC-8004, so the agent NFT belongs to the bot key.
    const reg = { ensName: name, displayName: req.display_name, description: req.context, a2aUrl: req.a2a_url, webUrl: `${webUrl.replace(/\/$/, '')}/bot/${label}` }
    let agentId = await this.knownAgentId(index, bot.address, resolver, name)
    if (agentId === undefined) {
      const receipt = await withLock(bot.address, () =>
        send(bot, { ...identityRegistry, functionName: 'register', args: [toDataUri(registrationFile(reg))] }, `bot key ${index} registers in ERC-8004`, { dryRun: false, log }),
      )
      agentId = agentIdFromReceipt(receipt!, bot.address)
      this.state.saveAgent(index, { agentId: agentId.toString(), tx: receipt!.transactionHash })
      txs.push(receipt!.transactionHash)
    }

    // Block 3: operator writes the agent records, grants the bot its keys and lists it;
    // the bot completes its registration file with its own id. Two accounts, in parallel.
    const finalCalls: Hex[] = []
    if ((await readText(this.client, resolver, name, 'degen-agent-id')) !== agentId.toString())
      finalCalls.push(...Object.entries(agentTexts(agentId)).map(([k, v]) => setTextCall(name, k, v)))
    for (const key of WRITABLE_KEYS) if (!(await canWriteText(this.client, resolver, key, bot.address))) finalCalls.push(grantTextKeyCall(key, bot.address))
    const burst3: BurstItem[] = []
    if (finalCalls.length) burst3.push({ call: multicallCall(resolver, finalCalls), what: `agent records and bot rights on ${name}` })
    const live = await this.liveLabels(infra)
    if (!live.includes(label))
      burst3.push({
        call: multicallCall(infra.parentResolver, [setTextCall(infra.project, FLEET_INDEX_KEY, JSON.stringify([...live, label]))]),
        what: `add ${label} to ${FLEET_INDEX_KEY}`,
      })
    const fileWithId = toDataUri(registrationFile({ ...reg, agentId }))
    const currentUri = await this.client.readContract({ ...identityRegistry, functionName: 'tokenURI', args: [agentId] })
    const [opHashes, botHash] = await Promise.all([
      sendBurst(op, burst3, log),
      currentUri === fileWithId
        ? Promise.resolve(undefined)
        : withLock(bot.address, () =>
            send(bot, { ...identityRegistry, functionName: 'setAgentURI', args: [agentId, fileWithId] }, `bot key ${index} adds its agent id to its registration file`, { dryRun: false, log }),
          ),
    ])
    txs.push(...opHashes)
    if (botHash) txs.push(botHash.transactionHash)
    this.invalidate()
    return { created: txs.length > 0, body: { label, name, address: bot.address, index, agent_id: agentId.toString(), tx_hashes: txs } }
  }

  private async generationOf(parent: string): Promise<number> {
    const r = await readName(this.client, this.nameOf(parent), ['degen-persona'])
    try {
      const gen = (JSON.parse(r.texts['degen-persona'] ?? '{}') as { gen?: unknown }).gen
      return typeof gen === 'number' ? gen + 1 : 1
    } catch {
      return 1
    }
  }

  /** Agent id of bot key N: from the resolver if already written, else from local state if the NFT is still the bot's. */
  private async knownAgentId(index: number, bot: Address, resolver: Address, name: string): Promise<bigint | undefined> {
    if (await hasCode(this.client, resolver)) {
      const onChain = await readText(this.client, resolver, name, 'degen-agent-id')
      if (onChain) return BigInt(onChain)
    }
    const saved = this.state.agent(index)
    if (!saved) return undefined
    const owner = await this.client.readContract({ ...identityRegistry, functionName: 'ownerOf', args: [BigInt(saved.agentId)] }).catch(() => zeroAddress)
    return owner.toLowerCase() === bot.toLowerCase() ? BigInt(saved.agentId) : undefined
  }

  // ---------------------------------------------------------------- PATCH /bots/{label}/records

  /** Write degen-* records with the bot's own key (or another bot's key for degen-inbox, once granted). */
  async patch(label: string, records: Partial<Record<WritableKey, string>>, writer?: string) {
    const infra = await this.infra()
    if (!(await this.liveLabels(infra)).includes(label)) throw new ApiError(404, 'not_found', `${label} is not in the live fleet`)
    const name = this.nameOf(label)
    const target = await this.botKeyOf(name)
    let signer = target.key
    if (writer && writer !== label) {
      if (!(await this.liveLabels(infra)).includes(writer)) throw new ApiError(404, 'not_found', `writer ${writer} is not in the live fleet`)
      signer = (await this.botKeyOf(this.nameOf(writer))).key
    }
    const entries = Object.entries(records).filter((e): e is [WritableKey, string] => typeof e[1] === 'string')
    if (!entries.length) throw new ApiError(400, 'invalid_request', 'no records to write')
    for (const [key] of entries)
      if (!(await canWriteText(this.client, target.resolver, key, signer.address)))
        throw new ApiError(403, 'not_allowed', `${signer.address} may not write ${key} on ${name}`)
    return withLock(signer.address, async () => {
      await this.topUp(signer.address)
      const receipt = await send(signer, multicallCall(target.resolver, entries.map(([k, v]) => setTextCall(name, k, v))), `write ${entries.map(([k]) => k).join(', ')} on ${name}`, {
        dryRun: false,
        log: (line) => this.log(`[patch ${label}]${line}`),
      })
      this.invalidate()
      return { label, name, tx_hash: receipt!.transactionHash }
    })
  }

  /** Bot key and resolver of a live name, checked against its address record. */
  private async botKeyOf(name: string): Promise<{ key: BotKey; resolver: Address; index: number }> {
    const r = await readName(this.client, name, ['degen-index'])
    const index = Number(r.texts['degen-index'])
    if (r.resolver === zeroAddress || !Number.isInteger(index) || index < 0) throw new ApiError(404, 'not_found', `${name} has no degen-index`)
    const key = botAccount(index)
    if (!r.address || r.address.toLowerCase() !== key.address.toLowerCase())
      throw new ApiError(502, 'chain_error', `${name} resolves to ${r.address}, but bot key ${index} is ${key.address}`)
    return { key, resolver: r.resolver, index }
  }

  private async topUp(bot: Address) {
    const balance = await this.client.getBalance({ address: bot })
    if (balance >= BOT_MIN_BALANCE) return
    await sendBurst(this.operator(), [{ transfer: { to: bot, value: BOT_FUND }, what: `top up ${bot} with ${formatEther(BOT_FUND)} ETH` }], this.log)
  }

  // ---------------------------------------------------------------- POST /bots/{label}/retire

  /** Status dead, epitaph in the inbox, rights revoked, name moved under graveyard.<project>. */
  async retire(label: string, epitaph?: string) {
    return withLock('fleet', () => this.doRetire(label, epitaph))
  }

  private async doRetire(label: string, epitaph?: string) {
    const op = this.operator()
    await this.ensureGraveyard(op)
    const infra = await this.infra(true)
    const graveyard = infra.graveyard!
    const name = this.nameOf(label)
    const log = (line: string) => this.log(`[retire ${label}]${line}`)
    const live = await this.liveLabels(infra)
    if (!live.includes(label)) {
      const dead = await this.graveLabels(infra)
      const match = [...dead].reverse().find((g) => g === label || g.startsWith(`${label}-n`))
      if (match) return { label: match, name: this.graveNameOf(match), previous_name: name, tx_hashes: [] as Hex[] }
      throw new ApiError(404, 'not_found', `${label} is not in the live fleet`)
    }
    const { key: bot, resolver, index } = await this.botKeyOf(name)
    const taken = (await readEntry(this.client, graveyard, label)).status !== 'AVAILABLE'
    const graveLabel = taken ? `${label}-n${index}` : label
    const graveName = this.graveNameOf(graveLabel)

    const onResolver: Hex[] = [setTextCall(name, 'degen-status', 'dead')]
    if (epitaph) {
      const notes = parseNotes(await readText(this.client, resolver, name, 'degen-inbox'))
      notes.push({ from: label, text: epitaph.slice(0, 140), t: Math.floor(Date.now() / 1000) })
      onResolver.push(setTextCall(name, 'degen-inbox', JSON.stringify(notes.slice(-INBOX_MAX_NOTES))))
    }
    for (const key of WRITABLE_KEYS) if (await canWriteText(this.client, resolver, key, bot.address)) onResolver.push(revokeTextKeyCall(key, bot.address))
    onResolver.push(linkToNodeCall(graveName, name))
    const dead = await this.graveLabels(infra)
    const txs = await sendBurst(
      op,
      [
        { call: multicallCall(resolver, onResolver), what: `mark ${name} dead and link ${graveName} to it` },
        { call: { address: graveyard, abi: userRegistryImplAbi, functionName: 'register', args: [graveLabel, bot.address, zeroAddress, resolver, 0n, infra.expiry] }, what: `register ${graveName}` },
        { call: { address: infra.fleet, abi: userRegistryImplAbi, functionName: 'unregister', args: [labelId(label)] }, what: `unregister ${name}` },
        {
          call: multicallCall(infra.parentResolver, [
            setTextCall(infra.project, FLEET_INDEX_KEY, JSON.stringify(live.filter((l) => l !== label))),
            setTextCall(this.graveyardName, GRAVEYARD_INDEX_KEY, JSON.stringify([...dead, graveLabel])),
          ]),
          what: `move ${label} from ${FLEET_INDEX_KEY} to ${GRAVEYARD_INDEX_KEY}`,
        },
      ],
      log,
    )
    this.invalidate()
    return { label: graveLabel, name: graveName, previous_name: name, tx_hashes: txs }
  }

  /** graveyard.<project>: its own registry, the parent resolver, an empty degen-graveyard. Idempotent. */
  async ensureGraveyard(op = this.operator(), log: Log = this.log) {
    const infra = await this.infra(true)
    const name = this.graveyardName
    const registry = await predictProxy(this.client, op.address, userRegistrySalt(name, 0n))
    const first: BurstItem[] = []
    if (!(await hasCode(this.client, registry)))
      first.push({ call: userRegistryDeployCall(userRegistrySalt(name, 0n), [{ account: op.address, roleBitmap: ALL_ROLES }]), what: `deploy graveyard registry ${registry}` })
    const entry = await readEntry(this.client, infra.fleet, 'graveyard')
    if (entry.status !== 'REGISTERED')
      first.push({ call: { address: infra.fleet, abi: userRegistryImplAbi, functionName: 'register', args: ['graveyard', op.address, registry, infra.parentResolver, 0n, infra.expiry] }, what: `register ${name}` })
    if (!(await readText(this.client, infra.parentResolver, name, 'agent-context')))
      first.push({
        call: multicallCall(infra.parentResolver, [
          setTextCall(name, 'agent-context', `Retired bots of the ${infra.project} fleet. Each <label>.${name} keeps its records; degen-graveyard lists them, oldest first.`),
          setTextCall(name, GRAVEYARD_INDEX_KEY, '[]'),
        ]),
        what: `records of ${name}`,
      })
    await sendBurst(op, first, log)
    const [parent, parentLabel] = await this.client.readContract({ address: registry, abi: userRegistryImplAbi, functionName: 'getParent' })
    if (parent.toLowerCase() !== infra.fleet.toLowerCase() || parentLabel !== 'graveyard')
      await sendBurst(op, [{ call: { address: registry, abi: userRegistryImplAbi, functionName: 'setParent', args: [infra.fleet, 'graveyard'] }, what: 'graveyard registry parent pointer' }], log)
    this.infraCache = undefined
    return registry
  }

  // ---------------------------------------------------------------- POST /bots/{label}/inbox-writers

  /** Let another bot's key write this bot's degen-inbox, and nothing else. */
  async grantInboxWriter(label: string, writer: string) {
    const infra = await this.infra()
    const live = await this.liveLabels(infra)
    if (!live.includes(label)) throw new ApiError(404, 'not_found', `${label} is not in the live fleet`)
    if (!live.includes(writer)) throw new ApiError(404, 'not_found', `writer ${writer} is not in the live fleet`)
    if (writer === label) throw new ApiError(400, 'invalid_request', 'a bot already writes its own inbox')
    const name = this.nameOf(label)
    const target = await this.botKeyOf(name)
    const w = await this.botKeyOf(this.nameOf(writer))
    const base = { label, name, writer, writer_address: w.key.address }
    if (await canWriteText(this.client, target.resolver, 'degen-inbox', w.key.address)) return { ...base, tx_hash: null }
    const [hash] = await sendBurst(this.operator(), [{ call: multicallCall(target.resolver, [grantTextKeyCall('degen-inbox', w.key.address)]), what: `let ${writer} write degen-inbox of ${name}` }], (line) => this.log(`[inbox ${label}]${line}`))
    return { ...base, tx_hash: hash! }
  }

  // ---------------------------------------------------------------- GET /bots/{label}/verify

  /** Check from chain what the name claims: address, ENSIP-25, ENSIP-28, ENSIP-31, status. */
  async verify(label: string) {
    const infra = await this.infra()
    const live = await this.liveLabels(infra)
    const dead = live.includes(label) ? [] : await this.graveLabels(infra)
    const isDead = !live.includes(label)
    if (isDead && !dead.includes(label)) throw new ApiError(404, 'not_found', `${label} is neither live nor in the graveyard`)
    const name = isDead ? this.graveNameOf(label) : this.nameOf(label)
    const bot = await this.readBot(label, name, isDead)
    if (!bot) throw new ApiError(404, 'not_found', `${name} does not resolve`)
    const checks: VerifyCheck[] = [
      this.checkAddress(bot),
      await this.checkEnsip25(bot),
      await this.checkEnsip28(bot, isDead ? this.nameOf(label) : undefined),
      checkEnsip31(bot),
      { check: 'status', ok: bot.status === 'alive', detail: bot.status },
    ]
    return { name, verified: checks.every((c) => c.ok), checks }
  }

  private checkAddress(bot: EnsBot): VerifyCheck {
    const index = Number(bot.records['degen-index'])
    if (!Number.isInteger(index) || index < 0) return { check: 'address', ok: false, detail: 'no degen-index record' }
    if (!config.hasMnemonic()) return { check: 'address', ok: true, detail: `address record ${bot.address}; bot keys not loaded, key ${index} not compared` }
    const expected = botAccount(index).address
    const ok = expected.toLowerCase() === bot.address.toLowerCase()
    return { check: 'address', ok, detail: ok ? `address record equals bot key ${index}` : `address record ${bot.address}, bot key ${index} is ${expected}` }
  }

  private async checkEnsip25(bot: EnsBot): Promise<VerifyCheck> {
    if (!bot.agent_id) return { check: 'ensip25', ok: false, detail: 'no degen-agent-id record' }
    const key = agentRegistrationRecordKey(bot.agent_id)
    if (!bot.records[key]) return { check: 'ensip25', ok: false, detail: `${key} is not set` }
    const id = BigInt(bot.agent_id)
    const [owner, uri] = await Promise.all([
      this.client.readContract({ ...identityRegistry, functionName: 'ownerOf', args: [id] }).catch(() => zeroAddress),
      this.client.readContract({ ...identityRegistry, functionName: 'tokenURI', args: [id] }).catch(() => ''),
    ])
    if (owner.toLowerCase() !== bot.address.toLowerCase())
      return { check: 'ensip25', ok: false, detail: `agent ${id} is owned by ${owner}, not by ${bot.address}` }
    const file = fromDataUri(uri) as { services?: { name?: string; endpoint?: string }[] } | undefined
    const names = (file?.services ?? []).filter((s) => s.name === 'ENS').map((s) => s.endpoint)
    const claims = names.includes(bot.name) || names.includes(this.nameOf(bot.label.replace(/-n\d+$/, '')))
    return {
      check: 'ensip25',
      ok: true,
      detail: `agent ${id} in ERC-8004 ${A.erc8004IdentityRegistry} is owned by the bot and ${key} is set${claims ? '; its registration file names this bot' : ''}`,
    }
  }

  /** ENSIP-28: every listed account has an unexpired EIP-712 consent for this name. */
  private async checkEnsip28(bot: EnsBot, liveName?: string): Promise<VerifyCheck> {
    const listed = bot.data[accountsKey(ACCOUNTS_CHAIN_ID)]
    if (!listed) return { check: 'ensip28', ok: false, detail: `no ${accountsKey(ACCOUNTS_CHAIN_ID)} record` }
    let accounts: Address[]
    try {
      accounts = decodeAccounts(listed)
    } catch (err) {
      return { check: 'ensip28', ok: false, detail: String(err) }
    }
    const now = BigInt(Math.floor(Date.now() / 1000))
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
      const signer = await recoverTypedDataAddress({
        ...consentTypedData({ name: bot.name, recordsChainId: SEPOLIA_CHAIN_ID, accountChainId: ACCOUNTS_CHAIN_ID, account, expiresAt }),
        signature,
      })
      if (signer.toLowerCase() !== account.toLowerCase()) {
        let forLive = false
        if (liveName) {
          const s = await recoverTypedDataAddress({ ...consentTypedData({ name: liveName, recordsChainId: SEPOLIA_CHAIN_ID, accountChainId: ACCOUNTS_CHAIN_ID, account, expiresAt }), signature })
          forLive = s.toLowerCase() === account.toLowerCase()
        }
        notes.push(forLive ? `${account}: consent was given to ${liveName}, not to this name` : `${account}: signature does not match`)
        continue
      }
      if (expiresAt <= now) {
        notes.push(`${account}: consent expired`)
        continue
      }
      good++
      latest = expiresAt > latest ? expiresAt : latest
    }
    const ok = accounts.length > 0 && good === accounts.length
    const until = latest ? `, expires ${new Date(Number(latest) * 1000).toISOString().slice(0, 10)}` : ''
    return { check: 'ensip28', ok, detail: `${good} of ${accounts.length} accounts on chain ${ACCOUNTS_CHAIN_ID} verified${until}${notes.length ? `; ${notes.join('; ')}` : ''}` }
  }
}

function checkEnsip31(bot: EnsBot): VerifyCheck {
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

type Note = { from: string; text: string; t: number }
function parseNotes(value: string): Note[] {
  try {
    const v: unknown = JSON.parse(value || '[]')
    return Array.isArray(v) ? (v.filter((n) => n && typeof n === 'object') as Note[]) : []
  } catch {
    return []
  }
}
