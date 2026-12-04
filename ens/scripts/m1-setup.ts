// M1: give the project its ENSv2 name on Sepolia and prove the role model.
//
//   <project>            registered through the ETH Registrar, owned by WALLET
//    ├ resolver          WALLET's PermissionedResolver (fleet context, degen-fleet index)
//    └ subregistry       fleet UserRegistry (WALLET holds the root roles)
//        └ canary        health-check subname with its own resolver
//
// Then bot 0 gets the right to write one text key on the canary resolver,
// writes it, and two forbidden writes are simulated to show they revert: another
// key on the same resolver, and the same key on another resolver.
//
// Idempotent: every step reads the chain first and skips work already done.
// Usage: npm run m1:setup [-- --dry-run]
import { parseArgs } from 'node:util'
import {
  formatEther,
  formatUnits,
  keccak256,
  parseEther,
  toHex,
  zeroAddress,
  type Address,
  type Hex,
} from 'viem'
import { config } from '../src/config'
import { addressOf, publicClient, revertReason, send, sendEth, type Signer } from '../src/chain'
import {
  ethRegistrarAbi,
  ethRegistryAbi,
  mockUsdcAbi,
  permissionedResolverImplAbi,
  sepoliaAddresses as A,
  userRegistryImplAbi,
} from '../src/deployments/sepolia'
import { dnsEncode } from '../src/encoding'
import {
  hasCode,
  ownedResolverSalt,
  predictProxy,
  resolverDeployCall,
  userRegistryDeployCall,
  userRegistrySalt,
} from '../src/factory'
import { Fleet } from '../src/fleet'
import { botAccount, ownerAccount } from '../src/keys'
import { labelId, readEntry } from '../src/read'
import { canWriteText, multicallCall, readText, setEthAddressCall, setTextCall } from '../src/resolver'
import { ALL_ROLES } from '../src/roles'
import { printReport } from './m1-read'

const { values: flags } = parseArgs({ options: { 'dry-run': { type: 'boolean', default: false } } })
const dryRun = flags['dry-run'] || process.env.DRY_RUN === '1'
const opts = { dryRun }

const ONE_YEAR = 365n * 24n * 60n * 60n
const ZERO32: Hex = `0x${'00'.repeat(32)}`
const CANARY = 'canary'
const FLEET_CONTEXT = (project: string) =>
  [
    `# DegenBot fleet (${project})`,
    'A fleet of AI trading bots with degenerate personalities, on testnets only.',
    `Each bot is <label>.${project}: read its agent-context, then talk to it at agent-endpoint[a2a].`,
    `The live fleet is the JSON array of labels in the degen-fleet text record of ${project}.`,
    `Retired bots move under graveyard.${project}.`,
    'Nothing here is financial advice and no bot is guaranteed to make money.',
  ].join('\n')

const client = publicClient()
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

/** Idempotency rests on predicted CREATE2 addresses: check them against the factory before deploying. */
async function checkPrediction(
  from: Address,
  call: ReturnType<typeof resolverDeployCall> | ReturnType<typeof userRegistryDeployCall>,
  predicted: Address,
) {
  const { result } = await client.simulateContract({ account: from, ...call })
  if (result.toLowerCase() !== predicted.toLowerCase()) throw new Error(`factory would deploy to ${result}, predicted ${predicted}`)
}

async function main() {
  const project = config.projectName()
  const [label, tld, ...rest] = project.split('.')
  if (!label || tld !== 'eth' || rest.length) throw new Error(`ENS_PROJECT_NAME must be <label>.eth, got ${project}`)

  // Without the key a dry run still works: calls are simulated from WALLET's address.
  const operator: Signer = config.hasOwnerKey() ? ownerAccount() : config.wallet()
  if (!dryRun && typeof operator === 'string') throw new Error('ENS_OWNER_PRIVATE_KEY is missing in .env; run with --dry-run')
  const op = addressOf(operator)

  console.log(`M1 setup for ${project} on Sepolia${dryRun ? ' (dry run: nothing is sent)' : ''}`)
  console.log(`  operator ${op}: ${formatEther(await client.getBalance({ address: op }))} ETH`)

  const admin = [{ account: op, roleBitmap: ALL_ROLES }]

  // 1. Parent resolver: WALLET's own PermissionedResolver, records set in initialize.
  console.log('\n1. Parent resolver')
  // WALLET's own resolver serves every name WALLET owns (the ENSv2 "owned resolver"),
  // so it may already exist for another project name: then only the records are written.
  const parentResolver = await predictProxy(client, op, ownedResolverSalt(op, 0n))
  const projectRecords = [
    setEthAddressCall(project, op),
    setTextCall(project, 'agent-context', FLEET_CONTEXT(project)),
    setTextCall(project, 'degen-fleet', '[]'),
  ]
  if (await hasCode(client, parentResolver)) {
    console.log(`  exists at ${parentResolver}`)
    if (await readText(client, parentResolver, project, 'agent-context')) console.log(`  ${project} records present`)
    else await send(operator, multicallCall(parentResolver, projectRecords), `write ${project} records`, opts)
  } else {
    const call = resolverDeployCall(ownedResolverSalt(op, 0n), admin, projectRecords)
    await checkPrediction(op, call, parentResolver)
    await send(operator, call, `deploy parent resolver ${parentResolver}`, opts)
  }

  // 2. Fleet registry: holds <label>.<project> subnames.
  console.log('\n2. Fleet registry')
  const fleet = await predictProxy(client, op, userRegistrySalt(project, 0n))
  if (await hasCode(client, fleet)) console.log(`  exists at ${fleet}`)
  else {
    const call = userRegistryDeployCall(userRegistrySalt(project, 0n), admin)
    await checkPrediction(op, call, fleet)
    await send(operator, call, `deploy fleet registry ${fleet}`, opts)
  }

  // 3. Register the project name (commit, wait, register) or check the existing entry.
  console.log(`\n3. ${project}`)
  const entry = await readEntry(client, A.ethRegistry, label)
  if (entry.status === 'REGISTERED' && entry.expiry * 1000n > BigInt(Date.now())) {
    if (entry.owner.toLowerCase() !== op.toLowerCase()) throw new Error(`${project} is owned by ${entry.owner}, not by WALLET`)
    console.log(`  registered to WALLET until ${new Date(Number(entry.expiry) * 1000).toISOString()}`)
    if (entry.resolver.toLowerCase() !== parentResolver.toLowerCase())
      await send(operator, { address: A.ethRegistry, abi: ethRegistryAbi, functionName: 'setResolver', args: [labelId(label), parentResolver] }, 'set resolver', opts)
    if (entry.subregistry.toLowerCase() !== fleet.toLowerCase())
      await send(operator, { address: A.ethRegistry, abi: ethRegistryAbi, functionName: 'setSubregistry', args: [labelId(label), fleet] }, 'set subregistry', opts)
  } else {
    await registerProjectName(operator, label, fleet, parentResolver)
  }

  // 4. Canonical parent of the fleet registry, so explorers can name it.
  console.log('\n4. Fleet registry parent pointer')
  const [parentReg, parentLabel] = (await hasCode(client, fleet))
    ? await client.readContract({ address: fleet, abi: userRegistryImplAbi, functionName: 'getParent' })
    : [zeroAddress, '']
  if (parentReg.toLowerCase() === A.ethRegistry.toLowerCase() && parentLabel === label) console.log('  already set')
  else await send(operator, { address: fleet, abi: userRegistryImplAbi, functionName: 'setParent', args: [A.ethRegistry, label] }, 'setParent', opts)

  // 5. canary.<project>: a subname with its own resolver, used as a health check.
  const canaryName = `${CANARY}.${project}`
  console.log(`\n5. ${canaryName}`)
  const canaryResolver = await predictProxy(client, op, ownedResolverSalt(op, 1n))
  const canaryRecords = [
    setEthAddressCall(canaryName, op),
    setTextCall(canaryName, 'agent-context', `Health-check name of the ${project} fleet. Not a bot.`),
    setTextCall(canaryName, 'degen-status', 'pending'),
  ]
  if (await hasCode(client, canaryResolver)) {
    console.log(`  resolver exists at ${canaryResolver}`)
    if (!(await readText(client, canaryResolver, canaryName, 'agent-context')))
      await send(operator, multicallCall(canaryResolver, canaryRecords), `write ${canaryName} records`, opts)
  } else {
    const call = resolverDeployCall(ownedResolverSalt(op, 1n), admin, canaryRecords)
    await checkPrediction(op, call, canaryResolver)
    await send(operator, call, `deploy canary resolver ${canaryResolver}`, opts)
  }
  const canaryEntry = (await hasCode(client, fleet)) ? await readEntry(client, fleet, CANARY) : undefined
  if (canaryEntry?.status === 'REGISTERED') console.log(`  registered, resolver ${canaryEntry.resolver}`)
  else {
    const parentExpiry = (await readEntry(client, A.ethRegistry, label)).expiry
    const expiry = parentExpiry > 0n ? parentExpiry : BigInt(Math.floor(Date.now() / 1000)) + ONE_YEAR
    await send(
      operator,
      { address: fleet, abi: userRegistryImplAbi, functionName: 'register', args: [CANARY, op, zeroAddress, canaryResolver, 0n, expiry] },
      `register ${canaryName}`,
      opts,
    )
  }

  // 6. Role model: bot 0 may write degen-status through the canary resolver and nothing else.
  console.log('\n6. Role model check with bot 0')
  const bot = botAccount(0)
  const canaryLive = await hasCode(client, canaryResolver)
  if (canaryLive && (await canWriteText(client, canaryResolver, 'degen-status', bot.address)))
    console.log(`  bot 0 (${bot.address}) already holds SET_TEXT for degen-status on the canary resolver`)
  else
    await send(
      operator,
      { address: canaryResolver, abi: permissionedResolverImplAbi, functionName: 'grantSetterRoles', args: [setTextCall('', 'degen-status', ''), bot.address] },
      'grant bot 0 SET_TEXT for degen-status on the canary resolver',
      opts,
    )
  const botBalance = await client.getBalance({ address: bot.address })
  if (botBalance < parseEther('0.0002')) await sendEth(operator, bot.address, parseEther('0.001'), 'fund bot 0 for gas', opts)
  else console.log(`  bot 0 has ${formatEther(botBalance)} ETH`)
  const current = canaryLive ? await readText(client, canaryResolver, canaryName, 'degen-status') : ''
  if (current === 'alive') console.log('  bot 0 already wrote degen-status = alive')
  else
    await send(
      bot,
      { address: canaryResolver, abi: permissionedResolverImplAbi, functionName: 'setText', args: [dnsEncode(canaryName), 'degen-status', 'alive'] },
      'bot 0 writes degen-status (allowed)',
      opts,
    )
  if (canaryLive) {
    await expectRevert(bot.address, canaryResolver, canaryName, 'agent-context', 'bot 0 writes agent-context on its resolver (forbidden key)')
    await expectRevert(bot.address, parentResolver, project, 'degen-status', `bot 0 writes degen-status on ${project} (forbidden resolver)`)
  }

  // 7. graveyard.<project>: where retired bots go (also created on the first retirement).
  console.log(`\n7. graveyard.${project}`)
  if (dryRun) console.log('  [dry-run] would deploy the graveyard registry and register graveyard.' + project)
  else {
    const registry = await new Fleet({ log: (line) => console.log(line) }).ensureGraveyard(ownerAccount())
    console.log(`  graveyard registry ${registry}`)
  }

  if (!dryRun) {
    console.log('\nRead-back')
    await printReport()
  }
}

async function registerProjectName(operator: Signer, label: string, fleet: Address, resolver: Address) {
  const op = addressOf(operator)
  const reg = { address: A.ethRegistrar, abi: ethRegistrarAbi } as const
  const available = await client.readContract({ ...reg, functionName: 'isAvailable', args: [label] })
  if (!available) throw new Error(`${label}.eth is not available`)
  const [base, premium] = await client.readContract({ ...reg, functionName: 'getRegisterPrice', args: [label, ONE_YEAR, A.mockUsdc] })
  const price = base + premium
  console.log(`  available; 1 year costs ${formatUnits(price, 6)} MockUSDC`)

  const usdc = { address: A.mockUsdc, abi: mockUsdcAbi } as const
  const balance = await client.readContract({ ...usdc, functionName: 'balanceOf', args: [op] })
  if (balance < price) await send(operator, { ...usdc, functionName: 'mint', args: [op, price * 2n] }, 'mint MockUSDC (public testnet faucet)', opts)
  const allowance = await client.readContract({ ...usdc, functionName: 'allowance', args: [op, A.ethRegistrar] })
  if (allowance < price) await send(operator, { ...usdc, functionName: 'approve', args: [A.ethRegistrar, price] }, 'approve MockUSDC for the registrar', opts)

  // The secret must survive a restart between commit and register, so it is
  // derived from a signature only the wallet can make.
  const secret =
    typeof operator === 'string'
      ? keccak256(toHex('dry-run'))
      : keccak256(await operator.signMessage!({ message: `DegenBot commit secret for ${label}.eth` }))
  const args = [label, op, secret, fleet, resolver, ONE_YEAR, ZERO32] as const
  const commitment = await client.readContract({ ...reg, functionName: 'makeCommitment', args })
  const [minAge, maxAge] = await Promise.all([
    client.readContract({ ...reg, functionName: 'MIN_COMMITMENT_AGE' }),
    client.readContract({ ...reg, functionName: 'MAX_COMMITMENT_AGE' }),
  ])
  let committedAt = await client.readContract({ ...reg, functionName: 'commitmentAt', args: [commitment] })
  const now = (await client.getBlock()).timestamp
  if (committedAt === 0n || now > committedAt + maxAge) {
    await send(operator, { ...reg, functionName: 'commit', args: [commitment] }, 'commit', opts)
    if (dryRun) {
      console.log(`  [dry-run] then wait ${minAge} s and call register(${label}, ...)`)
      return
    }
    committedAt = await client.readContract({ ...reg, functionName: 'commitmentAt', args: [commitment] })
  }
  for (;;) {
    const ts = (await client.getBlock()).timestamp
    if (ts >= committedAt + minAge + 1n) break
    console.log(`  waiting for the commitment to age: ${committedAt + minAge + 1n - ts} s left`)
    await sleep(10_000)
  }
  await send(
    operator,
    { ...reg, functionName: 'register', args: [label, op, secret, fleet, resolver, ONE_YEAR, A.mockUsdc, ZERO32] },
    `register ${label}.eth`,
    opts,
  )
}

async function expectRevert(from: Address, resolver: Address, name: string, key: string, what: string) {
  try {
    await client.simulateContract({
      account: from,
      address: resolver,
      abi: permissionedResolverImplAbi,
      functionName: 'setText',
      args: [dnsEncode(name), key, 'not allowed'],
    })
    console.log(`  UNEXPECTED: ${what} would succeed`)
    process.exitCode = 1
  } catch (err) {
    console.log(`  ${what}: reverts with ${revertReason(err)} (as intended)`)
  }
}

main().catch((err) => {
  console.error(`\nFAILED: ${err instanceof Error ? err.message : String(err)}`)
  process.exit(1)
})
