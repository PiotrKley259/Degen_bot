// The web app must sign exactly what the backend verifies: reproduce every
// signature in shared/api/signing.vector.json byte for byte.
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { mnemonicToAccount } from 'viem/accounts'
import { DOMAIN, TYPES, toCents, typedData, type PrimaryType } from '../lib/signing'

const vector = JSON.parse(readFileSync(new URL('../../shared/api/signing.vector.json', import.meta.url), 'utf8')) as {
  mnemonic: string
  address: string
  domain: typeof DOMAIN
  types: Record<string, { name: string; type: string }[]>
  cases: { primaryType: PrimaryType; message: Record<string, string | number>; signature: string }[]
}
const account = mnemonicToAccount(vector.mnemonic)

describe('signed writes (shared/api/signing.md)', () => {
  it('uses the vector domain and struct definitions', () => {
    expect(account.address).toBe(vector.address)
    expect(DOMAIN).toEqual(vector.domain)
    for (const [name, fields] of Object.entries(TYPES)) expect(fields).toEqual(vector.types[name])
  })

  for (const c of vector.cases) {
    it(`reproduces the ${c.primaryType} signature`, async () => {
      const fields = TYPES[c.primaryType]
      const message = Object.fromEntries(fields.map((f) => [f.name, f.type === 'uint256' ? BigInt(c.message[f.name]!) : c.message[f.name]!]))
      expect(await account.signTypedData(typedData(c.primaryType, message as never) as never)).toBe(c.signature)
    })
  }

  it('converts dollars to cents like the backend', () => {
    expect(toCents(19.99)).toBe(1999n)
    expect(toCents(250)).toBe(25000n)
    expect(toCents(0.015)).toBe(2n)
  })
})
