import { encodeAbiParameters, getAddress, type Address, type Hex } from 'viem'
import { sepolia } from 'viem/chains'

// Derive v3 SDK: src/signing/{modules,eip712}.ts and src/codecs/sessionKey.ts.
const sessionModule = '0xe330CF64ff6EbF41699aad344Cb21d78db1D2bb6'
const matching = '0xeB8d770ec18DB98Db922E9D83260A585b9F0DeAD'
const perpScope = 5n // trade:orderbook:perp
export const keyDays = 7

export function registration(owner: Address, bot: Address, subaccounts: number | number[], now: number, nonce: bigint) {
  const ids = Array.isArray(subaccounts) ? [...new Set(subaccounts)] : [subaccounts]
  if (!ids.length || ids.some(id => !Number.isSafeInteger(id) || id <= 0)) throw new Error('No valid trading subaccounts found.')
  const seconds = Math.floor(now / 1000)
  const expiry = seconds + keyDays * 86400
  const signatureExpiry = seconds + 600
  const data = encodeAbiParameters(
    [{ type: 'address' }, { type: 'uint256' }, { type: 'uint256[]' }, { type: 'uint256[]' }],
    [getAddress(bot), BigInt(expiry), [perpScope], ids.map(BigInt)],
  )
  const typedData = {
    domain: { name: 'Matching', version: '1.0', chainId: sepolia.id, verifyingContract: matching },
    types: { Action: [
      { name: 'subaccountId', type: 'uint256' }, { name: 'nonce', type: 'uint256' },
      { name: 'module', type: 'address' }, { name: 'data', type: 'bytes' },
      { name: 'expiry', type: 'uint256' }, { name: 'owner', type: 'address' }, { name: 'signer', type: 'address' },
    ] },
    primaryType: 'Action',
    // The signature grants this bot perpetual trading on the discovered subaccounts.
    message: { subaccountId: 0n, nonce, module: sessionModule, data, expiry: BigInt(signatureExpiry), owner, signer: owner },
  } as const
  return { typedData, params: {
    wallet: owner, signer: owner, public_session_key: bot, subaccount_ids: ids,
    expiry_sec: expiry, signature_expiry_sec: signatureExpiry, nonce: nonce.toString(),
    protocol_scopes: ['trade:orderbook:perp'], offchain_scopes: ['account_info'],
  } }
}

// One authenticated socket per connection form. No login signatures or private
// venue responses are routed through Next.js, shared between users, or persisted.
export class DeriveSession {
  private sequence = 0
  private constructor(private readonly socket: WebSocket) {}

  static async login(wallet: Address, sign: (timestamp: string) => Promise<Hex>) {
    const timestamp = Date.now()
    const signature = await sign(String(timestamp))
    const socket = new WebSocket('wss://testnet.api.derive.xyz/v3/ws')
    const session = new DeriveSession(socket)
    try {
      await new Promise<void>((resolve, reject) => {
        const timer = setTimeout(() => finish(new Error('Derive connection timed out.')), 15000)
        function finish(error?: Error) {
          clearTimeout(timer)
          socket.onopen = socket.onerror = socket.onclose = null
          if (error) reject(error)
          else resolve()
        }
        socket.onopen = () => finish()
        socket.onerror = socket.onclose = () => finish(new Error('Could not connect to Derive testnet.'))
      })
      const result = await session.request('public/login', { wallet, timestamp, signature })
      if (!Array.isArray(result) || !result.every(id => Number.isSafeInteger(id) && id >= 0)) {
        throw new Error('Derive returned an unexpected subaccount list.')
      }
      return { session, ids: (result as number[]).filter(id => id > 0) }
    } catch (error) {
      session.close()
      throw error
    }
  }

  async request(method: 'public/login' | 'private/set_session_key', params: Record<string, unknown>): Promise<unknown> {
    const socket = this.socket
    if (socket.readyState !== WebSocket.OPEN) throw new Error('Derive disconnected. Find your subaccounts again.')
    const id = ++this.sequence
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => fail('Derive timed out. Check the registration before retrying.'), 20000)
      function clean() {
        clearTimeout(timer)
        socket.removeEventListener('message', message)
        socket.removeEventListener('close', closed)
      }
      function fail(reason: string) { clean(); reject(new Error(reason)) }
      function closed() { fail('Derive disconnected. Find your subaccounts again.') }
      function message(event: MessageEvent) {
        let response
        try { response = JSON.parse(event.data) } catch { return }
        if (response?.id !== id) return
        if (response.error) return fail(response.error.message || 'Derive refused the request.')
        clean()
        resolve(response.result)
      }
      socket.addEventListener('message', message)
      socket.addEventListener('close', closed)
      try { socket.send(JSON.stringify({ id, method, params })) }
      catch { closed() }
    })
  }

  close() { this.socket.close() }
}
