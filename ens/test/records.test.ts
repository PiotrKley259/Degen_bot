// Record builders and their decoders, pinned to the values in shared/ens-records.md.
import { describe, expect, it } from 'vitest'
import { recoverTypedDataAddress } from 'viem'
import { privateKeyToAccount } from 'viem/accounts'
import { consentTypedData, decodeAccountProof, decodeAccounts, encodeAccounts, parseErc7930List, SEPOLIA_CHAIN_ID } from '../src/encoding'
import { agentIdFromReceipt, fromDataUri, registrationFile, toDataUri } from '../src/erc8004'
import { agentRegistrationRecordKey, agentTexts, PAYMENT_PREFERENCE, parseLabels, spawnData, spawnTexts } from '../src/records'

const bot = privateKeyToAccount('0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d') // anvil key 1

describe('record values', () => {
  it('payment-preference matches ens-records.md and parses back', () => {
    expect(PAYMENT_PREFERENCE).toBe('0x0001000003aa36a7000001000003aa36a714240b0316df57887dbbe58b586508b19e633a14aa')
    expect(parseErc7930List(PAYMENT_PREFERENCE)).toEqual([
      { chainType: 0, chainId: 11155111n, address: null },
      { chainType: 0, chainId: 11155111n, address: '0x240b0316Df57887DBBE58b586508b19e633a14aa' },
    ])
  })

  it('rejects truncated ERC-7930 data', () => {
    expect(() => parseErc7930List('0x0001000003aa36')).toThrow()
  })

  it('ENSIP-25 key names the Sepolia ERC-8004 registry', () => {
    expect(agentRegistrationRecordKey(7n)).toBe('agent-registration[0x0001000003aa36a7148004a818bfb912233c491871b3d84c89a494bd9e][7]')
    expect(agentTexts(7n)).toEqual({ [agentRegistrationRecordKey(7n)]: '1', 'degen-agent-id': '7' })
  })

  it('spawn texts follow the documented formats', () => {
    const t = spawnTexts({
      label: 'chad', displayName: 'Choo-Choo Chad', persona: 'train', venue: 'derive', index: 0, owner: null, parent: null, gen: 0,
      context: 'ctx', a2aUrl: 'http://localhost:8000/a2a/chad', webUrl: 'http://localhost:3000/',
    })
    expect(t['degen-persona']).toBe('{"key":"train","name":"Choo-Choo Chad","gen":0,"parent":null}')
    expect(t['agent-endpoint[web]']).toBe('http://localhost:3000/bot/chad')
    expect(t['degen-owner']).toBe('')
    expect(t['degen-index']).toBe('0')
    expect(t['degen-status']).toBe('alive')
  })

  it('ENSIP-28 records decode and the consent verifies for the live name only', async () => {
    const expiresAt = 1828000000n
    const name = 'chad.degenbots.eth'
    const sig = await bot.signTypedData(consentTypedData({ name, recordsChainId: SEPOLIA_CHAIN_ID, accountChainId: SEPOLIA_CHAIN_ID, account: bot.address, expiresAt }))
    const data = spawnData(bot.address, expiresAt, sig)
    expect(decodeAccounts(data['accounts[11155111]']!)).toEqual([bot.address])
    expect(decodeAccounts(encodeAccounts([bot.address, bot.address]))).toHaveLength(2)
    const proof = decodeAccountProof(data[`accounts[11155111][${bot.address.toLowerCase()}]`]!)
    expect(proof.expiresAt).toBe(expiresAt)
    const td = (n: string) => consentTypedData({ name: n, recordsChainId: SEPOLIA_CHAIN_ID, accountChainId: SEPOLIA_CHAIN_ID, account: bot.address, expiresAt })
    expect(await recoverTypedDataAddress({ ...td(name), signature: proof.signature })).toBe(bot.address)
    expect(await recoverTypedDataAddress({ ...td('chad.graveyard.degenbots.eth'), signature: proof.signature })).not.toBe(bot.address)
  })

  it('index records parse leniently', () => {
    expect(parseLabels('["chad","kevin"]')).toEqual(['chad', 'kevin'])
    expect(parseLabels('')).toEqual([])
    expect(parseLabels('not json')).toEqual([])
    expect(parseLabels('[1,"x"]')).toEqual(['x'])
  })
})

describe('ERC-8004 registration file', () => {
  it('round-trips through a data: URI and names the ENS name', () => {
    const file = registrationFile({ ensName: 'chad.degenbots.eth', displayName: 'Choo-Choo Chad', description: 'd', a2aUrl: 'http://x/a2a/chad', webUrl: 'http://w/bot/chad', agentId: 42n })
    const back = fromDataUri(toDataUri(file)) as typeof file
    expect(back.type).toBe('https://eips.ethereum.org/EIPS/eip-8004#registration-v1')
    expect(back.services).toContainEqual({ name: 'ENS', endpoint: 'chad.degenbots.eth', version: 'v1' })
    expect(back.services).toContainEqual({ name: 'A2A', endpoint: 'http://x/a2a/chad/.well-known/agent-card.json', version: '1.0' })
    expect(back.registrations).toEqual([{ agentId: 42, agentRegistry: 'eip155:11155111:0x8004A818BFB912233c491871b3d84c89A494BD9e' }])
  })

  it('reads the agent id from a Registered event', () => {
    const receipt = {
      transactionHash: '0x01',
      logs: [
        {
          address: '0x8004a818bfb912233c491871b3d84c89a494bd9e',
          // Registered(uint256 indexed agentId, string agentURI, address indexed owner)
          topics: [
            '0xca52e62c367d81bb2e328eb795f7c7ba24afb478408a26c0e201d155c449bc4a',
            '0x000000000000000000000000000000000000000000000000000000000000002a',
            `0x000000000000000000000000${bot.address.slice(2).toLowerCase()}`,
          ],
          data: '0x000000000000000000000000000000000000000000000000000000000000002000000000000000000000000000000000000000000000000000000000000000017800000000000000000000000000000000000000000000000000000000000000',
          blockNumber: 1n, transactionHash: '0x01', transactionIndex: 0, blockHash: '0x02', logIndex: 0, removed: false,
        },
      ],
    } as never
    expect(agentIdFromReceipt(receipt, bot.address)).toBe(42n)
  })
})
