// Bot N = m/44'/60'/0'/0/N. agents/ (Python) pins the same addresses.
import { describe, expect, it } from 'vitest'
import { config } from '../src/config'
import { botAccountFrom, botAddress, botPath } from '../src/keys'

const TEST_MNEMONIC = 'test test test test test test test test test test test junk'

describe('bot key derivation', () => {
  it('uses the standard path (checked with the public test mnemonic, no secret needed)', () => {
    expect(botPath(0)).toBe("m/44'/60'/0'/0/0")
    expect(botAccountFrom(TEST_MNEMONIC, 0).address).toBe('0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266')
    expect(botAccountFrom(TEST_MNEMONIC, 1).address).toBe('0x70997970C51812dc3A010C7d01b50e0d17dc79C8')
  })

  it.skipIf(!config.hasMnemonic())('derives the pinned project bot addresses from BOT_MNEMONIC', () => {
    // Public addresses, shared with Person A on 2026-12-04.
    expect(botAddress(0)).toBe('0x37766558007bcc397CDF9E5fD4Ca27a4A6B3046F')
    expect(botAddress(1)).toBe('0xb49a7d58341132ffe2c0Acf692a96C21B86aa77F')
    expect(botAddress(4)).toBe('0x98A4ee91E15a22b543810D3eC52cF183A9a1746B')
  })

  it('rejects bad indices', () => {
    expect(() => botAccountFrom(TEST_MNEMONIC, -1)).toThrow()
    expect(() => botAccountFrom(TEST_MNEMONIC, 1.5)).toThrow()
  })
})
