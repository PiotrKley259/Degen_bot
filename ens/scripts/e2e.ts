// End-to-end run against a live ENS service: spawn two bots, read the fleet,
// write records, share an inbox, verify, retire one. Every response is checked
// against shared/ens. Use a throwaway project name and high key indices:
//
//   ENS_PROJECT_NAME=degenbots-test.eth npm run setup
//   ENS_PROJECT_NAME=degenbots-test.eth ENS_SERVICE_PORT=8788 npm start
//   ENS_SERVICE_URL=http://127.0.0.1:8788 npm run e2e -- --first-index 1000
import { parseArgs } from 'node:util'
import { validator } from '../src/service/schemas'

const { values } = parseArgs({
  options: {
    'first-index': { type: 'string', default: '1000' },
    a: { type: 'string', default: 'alpha' },
    b: { type: 'string', default: 'beta' },
  },
})
const base = (process.env.ENS_SERVICE_URL ?? 'http://127.0.0.1:8787').replace(/\/$/, '')
const token = process.env.ENS_SERVICE_TOKEN?.trim()
const first = Number(values['first-index'])
const A = values.a!
const B = values.b!

let failures = 0
function check(ok: boolean, what: string, extra?: unknown) {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${what}${!ok && extra !== undefined ? `\n      ${JSON.stringify(extra).slice(0, 600)}` : ''}`)
  if (!ok) failures++
}

async function call(method: string, path: string, body?: unknown) {
  const t0 = Date.now()
  const res = await fetch(`${base}${path}`, {
    method,
    headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    signal: AbortSignal.timeout(300_000),
  })
  const json = (await res.json()) as any
  console.log(`      ${method} ${path} -> ${res.status} in ${((Date.now() - t0) / 1000).toFixed(1)} s`)
  return { status: res.status, json }
}

function matches(schema: string, body: unknown) {
  const v = validator(schema)
  return { ok: v(body) as boolean, errors: v.errors }
}

const spawnBody = (label: string, index: number, persona: string) => ({
  label,
  index,
  persona,
  venue: 'derive',
  display_name: `Test ${label}`,
  owner: null,
  parent: null,
  context: `${label} is a throwaway test bot of the DegenBot ENS service. It never trades.`,
  a2a_url: `http://127.0.0.1:8000/a2a/${label}`,
})

async function main() {
  console.log(`ENS service e2e against ${base}, bots ${A} (key ${first}) and ${B} (key ${first + 1})\n`)
  check((await call('GET', '/health')).status === 200, 'health')

  for (const [label, index, persona] of [[A, first, 'train'], [B, first + 1, 'knife']] as const) {
    const r = await call('POST', '/bots', spawnBody(label, index, persona))
    const m = matches('bots.post.response.schema.json', r.json)
    check([200, 201].includes(r.status) && m.ok, `spawn ${label}: ${r.json.name}, agent ${r.json.agent_id}, ${r.json.tx_hashes?.length} tx`, r.json.error ?? m.errors)
  }
  const again = await call('POST', '/bots', spawnBody(A, first, 'train'))
  check(again.status === 200 && again.json.tx_hashes?.length === 0, 'spawn is idempotent (200, no transaction)', again.json)
  const clash = await call('POST', '/bots', spawnBody(A, first + 1, 'train'))
  check(clash.status === 409 && clash.json.error?.code === 'label_taken', 'same label, other key: 409 label_taken', clash.json)

  const fleet = await call('GET', '/bots')
  const fm = matches('bots.get.response.schema.json', fleet.json)
  const a = fleet.json.bots?.find((x: any) => x.label === A)
  check(fm.ok && a?.status === 'alive' && !!fleet.json.bots.find((x: any) => x.label === B), `GET /bots lists ${A} and ${B}`, fm.errors ?? fleet.json)
  check(!!a?.records?.['agent-context'] && !!a?.data?.['payment-preference'] && Object.keys(a?.records ?? {}).some((k) => k.startsWith('agent-registration[')), `${A} has ENSIP-26, -25 and -31 records`, a)

  const v1 = await call('GET', `/bots/${A}/verify`)
  check(matches('verify.get.response.schema.json', v1.json).ok && v1.json.verified === true, `verify ${A}: ${v1.json.checks?.map((c: any) => `${c.check}=${c.ok}`).join(' ')}`, v1.json)

  const stats = JSON.stringify({ score: 1.5, ret: 3.2, mdd: 2.1, trades: 4, t: Math.floor(Date.now() / 1000) })
  const p1 = await call('PATCH', `/bots/${A}/records`, { records: { 'degen-stats': stats, 'degen-idea': '' } })
  check(p1.status === 200 && matches('records.patch.response.schema.json', p1.json).ok, `${A} writes degen-stats with its own key`, p1.json)

  const inbox = JSON.stringify([{ from: B, text: 'nice entry, terrible exit', t: Math.floor(Date.now() / 1000) }])
  const early = await call('PATCH', `/bots/${A}/records`, { records: { 'degen-inbox': inbox }, writer: B })
  check(early.status === 403 && early.json.error?.code === 'not_allowed', `${B} cannot write ${A}'s inbox before the grant`, early.json)
  const g1 = await call('POST', `/bots/${A}/inbox-writers`, { writer: B })
  check(g1.status === 200 && matches('inbox-writers.post.response.schema.json', g1.json).ok && !!g1.json.tx_hash, `grant ${B} the ${A} inbox`, g1.json)
  const g2 = await call('POST', `/bots/${A}/inbox-writers`, { writer: B })
  check(g2.status === 200 && g2.json.tx_hash === null, 'grant is idempotent', g2.json)
  const p2 = await call('PATCH', `/bots/${A}/records`, { records: { 'degen-inbox': inbox }, writer: B })
  check(p2.status === 200, `${B} writes ${A}'s inbox with its own key`, p2.json)
  const p3 = await call('PATCH', `/bots/${A}/records`, { records: { 'degen-stats': '{}' }, writer: B })
  check(p3.status === 403, `${B} still cannot write ${A}'s degen-stats`, p3.json)

  const r1 = await call('POST', `/bots/${B}/retire`, { epitaph: 'Bought the top, sold the bottom. Consistent.' })
  check(r1.status === 200 && matches('retire.post.response.schema.json', r1.json).ok && r1.json.name?.includes('.graveyard.'), `retire ${B} -> ${r1.json.name}`, r1.json)
  const r2 = await call('POST', `/bots/${B}/retire`, {})
  check(r2.status === 200 && r2.json.tx_hashes?.length === 0, 'retire is idempotent', r2.json)

  const after = await call('GET', '/bots')
  const a2 = after.json.bots?.find((x: any) => x.label === A)
  const b2 = after.json.bots?.find((x: any) => x.name === r1.json.name)
  check(a2?.records?.['degen-stats'] === stats && a2?.records?.['degen-inbox'] === inbox, `${A} shows the new stats and inbox`, a2?.records)
  check(b2?.status === 'dead' && b2?.records?.['degen-status'] === 'dead' && (b2?.records?.['degen-inbox'] ?? '').includes('Consistent'), `${B} resolves under the graveyard, dead, with its epitaph`, b2)

  const v2 = await call('GET', `/bots/${r1.json.label}/verify`)
  const e28 = v2.json.checks?.find((c: any) => c.check === 'ensip28')
  check(v2.json.verified === false && e28?.ok === false, `verify retired ${B}: ${e28?.detail}`, v2.json)

  console.log(failures ? `\n${failures} check(s) failed` : '\nall checks passed')
  process.exitCode = failures ? 1 : 0
}

main().catch((err) => {
  console.error(`FAILED: ${err instanceof Error ? err.message : String(err)}`)
  process.exit(1)
})
