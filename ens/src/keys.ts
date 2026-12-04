// Bot keys and the project wallet key. Bot N uses m/44'/60'/0'/0/N under
// BOT_MNEMONIC; agents/ (Python) derives the same addresses.
import type { Address } from 'viem'
import { mnemonicToAccount, privateKeyToAccount } from 'viem/accounts'
import { config, ConfigError } from './config'

export const botPath = (n: number) => `m/44'/60'/0'/0/${n}` as const

export function botAccountFrom(mnemonic: string, n: number) {
  if (!Number.isInteger(n) || n < 0) throw new Error(`bad bot index ${n}`)
  return mnemonicToAccount(mnemonic, { addressIndex: n })
}

export const botAccount = (n: number) => botAccountFrom(config.mnemonic(), n)
export const botAddress = (n: number): Address => botAccount(n).address

/** The project wallet. Refuses a key that does not match WALLET. */
export function ownerAccount() {
  const account = privateKeyToAccount(config.ownerKey())
  const wallet = config.wallet()
  if (account.address !== wallet) {
    throw new ConfigError(`ENS_OWNER_PRIVATE_KEY derives to ${account.address}, but WALLET is ${wallet}`)
  }
  return account
}
