// Start the ENS service: npm start (ENS_SERVICE_HOST / ENS_SERVICE_PORT, default 127.0.0.1:8787).
import { serve } from '@hono/node-server'
import { formatEther } from 'viem'
import { publicClient } from '../chain'
import { config } from '../config'
import { Fleet } from '../fleet'
import { ownerAccount } from '../keys'
import { createApp } from './app'

const host = process.env.ENS_SERVICE_HOST?.trim() || '127.0.0.1'
const port = Number(process.env.ENS_SERVICE_PORT?.trim() || 8787)
const token = process.env.ENS_SERVICE_TOKEN?.trim() || undefined

const fleet = new Fleet()
const app = createApp(fleet, { token })

const op = ownerAccount()
const infra = await fleet.infra()
const balance = await publicClient().getBalance({ address: op.address })
console.log(`ENS service for ${config.projectName()} on Sepolia`)
console.log(`  operator ${op.address}: ${formatEther(balance)} ETH`)
console.log(`  parent resolver ${infra.parentResolver}, fleet registry ${infra.fleet}, graveyard ${infra.graveyard ?? '(created at the first retirement)'}`)
console.log(`  auth: ${token ? 'bearer token required' : 'none (bind to localhost only)'}`)

serve({ fetch: app.fetch, hostname: host, port }, (info) => console.log(`listening on http://${info.address}:${info.port}`))
