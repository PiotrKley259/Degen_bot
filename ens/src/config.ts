// Environment for the ENS service and scripts. Values come from the repo-root
// .env (git-ignored). Secrets are read here and never logged.
import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { getAddress, isAddress, isHex, type Address, type Hex } from 'viem'

const ROOT_ENV = fileURLToPath(new URL('../../.env', import.meta.url))
const envPath = process.env.DOTENV_PATH ?? ROOT_ENV
if (existsSync(envPath)) process.loadEnvFile(envPath)

export class ConfigError extends Error {}

function read(name: string): string | undefined {
  const v = process.env[name]?.trim()
  return v ? v : undefined
}

function need(name: string): string {
  const v = read(name)
  if (!v) throw new ConfigError(`${name} is missing in .env (see .env.example)`)
  return v
}

export const config = {
  rpcUrl: () => need('SEPOLIA_RPC_URL'),
  /** Project name, for example degenbots.eth. */
  projectName: () => (read('ENS_PROJECT_NAME') ?? 'degenbots.eth').toLowerCase(),
  mnemonic: () => need('BOT_MNEMONIC'),
  hasMnemonic: () => read('BOT_MNEMONIC') !== undefined,
  /** The project wallet: owns the project name and signs operator transactions. */
  wallet: (): Address => {
    const w = need('WALLET')
    if (!isAddress(w)) throw new ConfigError('WALLET is not an address')
    return getAddress(w)
  },
  ownerKey: (): Hex => {
    const k = need('ENS_OWNER_PRIVATE_KEY')
    const hex = (k.startsWith('0x') ? k : `0x${k}`) as Hex
    if (!isHex(hex) || hex.length !== 66) throw new ConfigError('ENS_OWNER_PRIVATE_KEY is not a 32-byte hex key')
    return hex
  },
  hasOwnerKey: () => read('ENS_OWNER_PRIVATE_KEY') !== undefined,
  /** Base URLs written into agent-endpoint records. */
  backendUrl: () => read('PUBLIC_BASE_URL') ?? 'http://127.0.0.1:8000',
  webUrl: () => read('NEXT_PUBLIC_WEB_URL') ?? 'http://localhost:3000',
}
