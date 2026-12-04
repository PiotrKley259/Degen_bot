// Copy the browser-safe ENS modules from ens/src into web/lib/ens, so the web
// app reads names and runs the ENSIP checks with exactly the service's code.
//   node scripts/sync-ens.mjs           copy
//   node scripts/sync-ens.mjs --check   fail if a copy differs (CI)
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs'
import { dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const FILES = [
  'deployments/sepolia.ts',
  'encoding.ts',
  'erc8004.ts',
  'read.ts',
  'records.ts',
  'resolver.ts',
  'roles.ts',
  'verify.ts',
]
const src = fileURLToPath(new URL('../../ens/src/', import.meta.url))
const dst = fileURLToPath(new URL('../lib/ens/', import.meta.url))
const check = process.argv.includes('--check')
const header = (f) => `// Copied from ens/src/${f} by \`npm run sync:ens\` in web/. Edit the original, then sync.\n`

let stale = 0
for (const f of FILES) {
  const want = header(f) + readFileSync(src + f, 'utf8')
  const target = dst + f
  const have = existsSync(target) ? readFileSync(target, 'utf8') : null
  if (have === want) continue
  if (check) {
    console.error(`stale: web/lib/ens/${f} differs from ens/src/${f}; run npm run sync:ens in web/`)
    stale++
    continue
  }
  mkdirSync(dirname(target), { recursive: true })
  writeFileSync(target, want)
  console.log(`synced lib/ens/${f}`)
}
if (stale) process.exit(1)
if (check) console.log(`lib/ens matches ens/src (${FILES.length} files)`)
