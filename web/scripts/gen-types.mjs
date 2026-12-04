// TypeScript types for the backend API, generated from shared/api/*.schema.json.
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { compileFromFile } from 'json-schema-to-typescript'

const dir = fileURLToPath(new URL('../../shared/api/', import.meta.url))
const out = fileURLToPath(new URL('../lib/api-types.ts', import.meta.url))
const files = readdirSync(dir).filter((f) => f.endsWith('.schema.json') && f !== 'common.schema.json').sort()
const seen = new Set()
let ts = '// Generated from shared/api by `npm run gen:types` in web/. Do not edit.\n/* eslint-disable */\n'
for (const f of files) {
  const code = await compileFromFile(dir + f, { cwd: dir, bannerComment: '', additionalProperties: false, declareExternallyReferenced: true, format: true })
  // Drop declarations an earlier schema already emitted (the shared common definitions).
  for (const block of code.split(/\n(?=export )/)) {
    const name = block.match(/^export (?:interface|type) (\w+)/)?.[1]
    if (name && seen.has(name)) continue
    if (name) seen.add(name)
    ts += block.trimEnd() + '\n'
  }
}
// Enums the UI offers as choices (persona, venue, mode), with their schema descriptions.
const common = JSON.parse(readFileSync(dir + 'common.schema.json', 'utf8'))
ts += '\n/** Choices from shared/api/common.schema.json. */\nexport const ENUMS = {\n'
for (const name of ['Persona', 'Venue', 'Mode']) ts += `  ${name}: ${JSON.stringify(common.$defs[name].enum)},\n`
ts += '} as const\n'
if (process.argv.includes('--check')) {
  let have = ''
  try {
    have = readFileSync(out, 'utf8')
  } catch {}
  if (have !== ts) {
    console.error('stale: web/lib/api-types.ts differs from shared/api; run npm run gen:types in web/')
    process.exit(1)
  }
  console.log(`lib/api-types.ts matches shared/api (${files.length} schemas)`)
} else {
  writeFileSync(out, ts)
  console.log(`wrote ${out} from ${files.length} schemas`)
}
