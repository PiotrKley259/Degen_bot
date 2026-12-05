import { decodeAbiParameters, type Address } from 'viem'
import { describe, expect, it } from 'vitest'
import { registration } from '../lib/derive-session'

const owner: Address = '0x1111111111111111111111111111111111111111'
const bot: Address = '0x2222222222222222222222222222222222222222'

describe('Derive testnet registration', () => {
  it('signs one expiring perp-only grant for exactly the selected subaccount', () => {
    const now = 1800000000000
    const nonce = BigInt(now) * 1000000n
    const { typedData, params } = registration(owner, bot, 23, now, nonce)
    expect(typedData.domain.chainId).toBe(11155111)
    expect(typedData.message).toMatchObject({ owner, signer: owner, subaccountId: 0n, nonce })
    expect(params).toMatchObject({
      wallet: owner, public_session_key: bot, subaccount_ids: [23], protocol_scopes: ['trade:orderbook:perp'],
      expiry_sec: now / 1000 + 7 * 86400, signature_expiry_sec: now / 1000 + 600, nonce: nonce.toString(),
    })
    expect(typedData.message.expiry).toBe(BigInt(params.signature_expiry_sec))
    expect(decodeAbiParameters(
      [{ type: 'address' }, { type: 'uint256' }, { type: 'uint256[]' }, { type: 'uint256[]' }],
      typedData.message.data,
    )).toEqual([bot, BigInt(params.expiry_sec), [5n], [23n]])
  })
  it('authorizes all discovered subaccounts in one signature', () => {
    const { typedData, params } = registration(owner, bot, [23, 42, 23], 1800000000000, 1n)
    expect(params.subaccount_ids).toEqual([23, 42])
    expect(decodeAbiParameters(
      [{ type: 'address' }, { type: 'uint256' }, { type: 'uint256[]' }, { type: 'uint256[]' }],
      typedData.message.data,
    )[3]).toEqual([23n, 42n])
    expect(() => registration(owner, bot, [], Date.now(), 1n)).toThrow()
  })
  it.each([0, -1, 1.5, NaN, Number.MAX_SAFE_INTEGER + 1])('refuses an invalid subaccount %s', id => {
    expect(() => registration(owner, bot, id, Date.now(), 1n)).toThrow()
  })
})
