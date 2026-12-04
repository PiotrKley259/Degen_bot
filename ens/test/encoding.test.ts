// Vectors copied from the ENSIP texts (docs.ens.domains/ensip/25, 28, 31).
import { describe, expect, it } from 'vitest'
import {
  concat,
  decodeAbiParameters,
  decodeFunctionData,
  encodeAbiParameters,
  hashTypedData,
  keccak256,
  namehash,
  stringToHex,
  toHex,
  type Hex,
} from 'viem'
import { privateKeyToAccount } from 'viem/accounts'
import { recoverTypedDataAddress } from 'viem'
import {
  accountProofKey,
  accountsKey,
  agentRegistrationKey,
  consentTypedData,
  dnsEncode,
  encodeAccountProof,
  encodeAccounts,
  erc7930,
  paymentPreference,
  SEPOLIA_CHAIN_ID,
} from '../src/encoding'
import { permissionedResolverImplAbi } from '../src/deployments/sepolia'
import { grantTextKeyCall, setEthAddressCall, setTextCall } from '../src/resolver'
import { coinTypeResource, keyResource } from '../src/roles'

describe('ERC-7930 (ENSIP-25 and ENSIP-31 examples)', () => {
  it('encodes the ERC-8004 mainnet registry like ENSIP-25', () => {
    expect(erc7930(1, '0x8004A169FB4a3325136EB29fA0ceB6D2e539a432')).toBe(
      '0x000100000101148004a169fb4a3325136eb29fa0ceb6d2e539a432',
    )
    expect(agentRegistrationKey(1, '0x8004A169FB4a3325136EB29fA0ceB6D2e539a432', 167n)).toBe(
      'agent-registration[0x000100000101148004a169fb4a3325136eb29fa0ceb6d2e539a432][167]',
    )
  })

  it('builds the 62-byte ENSIP-31 example record', () => {
    const usdcEth = erc7930(1, '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48')
    const usdcBase = erc7930(8453, '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913')
    const eth = erc7930(1)
    expect(usdcEth).toBe('0x00010000010114a0b86991c6218b36c1d19d4a2e9eb0ce3606eb48')
    expect(usdcBase).toBe('0x0001000002210514833589fcd6edb6e08f4c7c32d4f71b54bda02913')
    expect(eth).toBe('0x00010000010100')
    expect(paymentPreference([usdcEth, usdcBase, eth])).toBe(
      '0x00010000010114a0b86991c6218b36c1d19d4a2e9eb0ce3606eb480001000002210514833589fcd6edb6e08f4c7c32d4f71b54bda0291300010000010100',
    )
  })

  it('uses a 3-byte chain reference for Sepolia', () => {
    expect(erc7930(SEPOLIA_CHAIN_ID)).toBe('0x0001000003aa36a700')
    expect(erc7930(SEPOLIA_CHAIN_ID, '0x8004A818BFB912233c491871b3d84c89A494BD9e')).toBe(
      '0x0001000003aa36a7148004a818bfb912233c491871b3d84c89a494bd9e',
    )
  })
})

describe('ENSIP-28 owned accounts', () => {
  const CONSENT_TYPEHASH = '0x8dff32c14409d396587044aa7663b77f60b1d374ec13710f3f0acdc3a810a94d'
  const DOMAIN_TYPEHASH = '0xc2f8787176b8ac6bf7215b4adcc1e069bf4ab82d9ab1df05a57a91d425935b6e'
  const domainSeparator = (chainId: number): Hex =>
    keccak256(
      encodeAbiParameters(
        [{ type: 'bytes32' }, { type: 'bytes32' }, { type: 'bytes32' }, { type: 'uint256' }],
        [DOMAIN_TYPEHASH, keccak256(stringToHex('ENS Name Owned Accounts')), keccak256(stringToHex('1')), BigInt(chainId)],
      ),
    )

  it('has the type hashes and domain separators printed in the ENSIP', () => {
    expect(keccak256(stringToHex('Consent(bytes32 node,uint256 accountChainId,address account,uint256 expiresAt)'))).toBe(CONSENT_TYPEHASH)
    expect(keccak256(stringToHex('EIP712Domain(string name,string version,uint256 chainId)'))).toBe(DOMAIN_TYPEHASH)
    expect(domainSeparator(1)).toBe('0xefbd5fd6831eeaf1b039217878898cb25c5afb12a1789321e1e4b870d56bdab0')
    expect(domainSeparator(SEPOLIA_CHAIN_ID)).toBe('0x0e8de794261382cbb6e04b05bebc36d7e32e3461ee7f992d81fb7236a1419cd6')
  })

  it('produces the same EIP-712 digest as the manual construction', () => {
    const td = consentTypedData({
      name: 'chad.degenbot.eth',
      recordsChainId: SEPOLIA_CHAIN_ID,
      accountChainId: SEPOLIA_CHAIN_ID,
      account: '0x37766558007bcc397CDF9E5fD4Ca27a4A6B3046F',
      expiresAt: 1798761600n,
    })
    const structHash = keccak256(
      encodeAbiParameters(
        [{ type: 'bytes32' }, { type: 'bytes32' }, { type: 'uint256' }, { type: 'address' }, { type: 'uint256' }],
        [CONSENT_TYPEHASH, namehash('chad.degenbot.eth'), BigInt(SEPOLIA_CHAIN_ID), td.message.account, 1798761600n],
      ),
    )
    const digest = keccak256(concat(['0x1901', domainSeparator(SEPOLIA_CHAIN_ID), structHash]))
    expect(hashTypedData(td)).toBe(digest)
  })

  it('signs and recovers a consent', async () => {
    const signer = privateKeyToAccount(`0x${'11'.repeat(32)}`)
    const td = consentTypedData({
      name: 'chad.degenbot.eth',
      recordsChainId: SEPOLIA_CHAIN_ID,
      accountChainId: SEPOLIA_CHAIN_ID,
      account: signer.address,
      expiresAt: 1798761600n,
    })
    const signature = await signer.signTypedData(td)
    expect(await recoverTypedDataAddress({ ...td, signature })).toBe(signer.address)
  })

  it('encodes the listing and proof records like the ENSIP example', () => {
    expect(accountsKey(1)).toBe('accounts[1]')
    expect(accountProofKey(1, '0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045')).toBe(
      'accounts[1][0xd8da6bf26964af9d7eed9e03e53415d37aa96045]',
    )
    expect(encodeAccounts(['0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045', '0xb8c2C29ee19D8307cb7255e1Cd9CbDE883A267d5'])).toBe(
      '0x000000000000000000000000d8da6bf26964af9d7eed9e03e53415d37aa96045000000000000000000000000b8c2c29ee19d8307cb7255e1cd9cbde883a267d5',
    )
    const sig: Hex = `0x${'ab'.repeat(65)}`
    expect(encodeAccountProof(1798761600n, sig)).toBe(
      encodeAbiParameters([{ type: 'uint256' }, { type: 'bytes' }], [1798761600n, sig]),
    )
  })
})

describe('names and resolver resources', () => {
  it('DNS-encodes names', () => {
    expect(dnsEncode('degenbot.eth')).toBe(`0x08${toHex('degenbot').slice(2)}03${toHex('eth').slice(2)}00`)
  })

  it('computes resolver resources like PermissionedResolverLib.resource', () => {
    // resource(string) = keccak256(bytes(s)); resource(uint256) = keccak256(abi.encodePacked(x))
    expect(keyResource('degen-status')).toBe(BigInt(keccak256(stringToHex('degen-status'))))
    expect(coinTypeResource(60n)).toBe(BigInt(keccak256(`0x${60n.toString(16).padStart(64, '0')}`)))
  })

  it('encodes setters with the DNS-encoded name', () => {
    const { functionName, args } = decodeFunctionData({ abi: permissionedResolverImplAbi, data: setTextCall('chad.degenbots.eth', 'degen-status', 'alive') })
    expect(functionName).toBe('setText')
    expect(args).toEqual([dnsEncode('chad.degenbots.eth'), 'degen-status', 'alive'])
    const addr = decodeFunctionData({ abi: permissionedResolverImplAbi, data: setEthAddressCall('chad.degenbots.eth', '0x70997970C51812dc3A010C7d01b50e0d17dc79C8') })
    expect(addr.args).toEqual([dnsEncode('chad.degenbots.eth'), 60n, '0x70997970c51812dc3a010c7d01b50e0d17dc79c8'])
  })

  it('builds grantSetterRoles so that decodeSetter yields the key resource', () => {
    const { functionName, args } = decodeFunctionData({ abi: permissionedResolverImplAbi, data: grantTextKeyCall('degen-inbox', '0x70997970C51812dc3A010C7d01b50e0d17dc79C8') })
    expect(functionName).toBe('grantSetterRoles')
    const [setter, account] = args as [Hex, Hex]
    expect(account).toBe('0x70997970C51812dc3A010C7d01b50e0d17dc79C8')
    // decodeSetter: abi.decode(setter[4:], (bytes, string)) -> key; resource = keccak256(bytes(key))
    const [, key] = decodeAbiParameters([{ type: 'bytes' }, { type: 'string' }], `0x${setter.slice(10)}`)
    expect(BigInt(keccak256(stringToHex(key)))).toBe(keyResource('degen-inbox'))
  })
})
