// M1 read-back: what the registries say and what any ENS client resolves.
// Usage: npm run m1:read
import { pathToFileURL } from 'node:url'
import { config } from '../src/config'
import { publicClient } from '../src/chain'
import { sepoliaAddresses as A } from '../src/deployments/sepolia'
import { botAddress } from '../src/keys'
import { readEntry, resolveName, type RegistryEntry } from '../src/read'
import { canWriteText } from '../src/resolver'

const fmtEntry = (e: RegistryEntry) =>
  [
    `  registry    ${e.registry}`,
    `  status      ${e.status}`,
    `  owner       ${e.owner}`,
    `  expiry      ${e.expiry ? new Date(Number(e.expiry) * 1000).toISOString() : '-'}`,
    `  resolver    ${e.resolver}`,
    `  subregistry ${e.subregistry}`,
  ].join('\n')

export async function printReport() {
  const client = publicClient()
  const project = config.projectName()
  const label = project.split('.')[0]!
  const canary = `canary.${project}`

  const parent = await readEntry(client, A.ethRegistry, label)
  console.log(`${project} in the .eth registry\n${fmtEntry(parent)}`)
  if (parent.status !== 'REGISTERED') return

  const canaryEntry = await readEntry(client, parent.subregistry, 'canary')
  console.log(`\n${canary} in the fleet registry\n${fmtEntry(canaryEntry)}`)

  console.log('\nThrough the Universal Resolver (what any ENS client sees)')
  for (const [name, keys] of [
    [project, ['agent-context', 'degen-fleet']],
    [canary, ['agent-context', 'degen-status']],
  ] as const) {
    const r = await resolveName(client, name, [...keys])
    console.log(`  ${r.name}\n    address        ${r.address ?? '(none)'}`)
    for (const [k, v] of Object.entries(r.texts)) console.log(`    ${k.padEnd(14)} ${v === null ? '(none)' : JSON.stringify(v.length > 90 ? `${v.slice(0, 90)}...` : v)}`)
  }

  if (canaryEntry.status === 'REGISTERED' && config.hasMnemonic()) {
    const bot = botAddress(0)
    console.log(`\nRights of bot 0 (${bot})`)
    console.log(`  SET_TEXT degen-status on the canary resolver:  ${await canWriteText(client, canaryEntry.resolver, 'degen-status', bot)}`)
    console.log(`  SET_TEXT agent-context on the canary resolver: ${await canWriteText(client, canaryEntry.resolver, 'agent-context', bot)}`)
    console.log(`  SET_TEXT degen-status on the ${project} resolver: ${await canWriteText(client, parent.resolver, 'degen-status', bot)}`)
  }

  console.log(`\nENS app: https://sepolia.app.ens.domains/${project}`)
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  printReport().catch((err) => {
    console.error(`FAILED: ${err instanceof Error ? err.message : String(err)}`)
    process.exit(1)
  })
}
