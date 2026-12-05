# Signed writes

Every POST to the backend proves which wallet sent it. The body carries

```json
{ "user": "0x...", "auth": { "issued_at": 1796400000, "signature": "0x..." }, "...": "..." }
```

`signature` is an EIP-712 typed-data signature made by `user`, so MetaMask
shows the user readable fields ("Follow call_0007 with 1999 cents") instead
of a hash. GET requests are public and unsigned.

## Domain

```json
{ "name": "DegenBot", "version": "1", "chainId": 11155111 }
```

No `verifyingContract` and no `salt`.

## One struct per action

| Endpoint                   | primaryType   | Fields, in order                                                                                              |
|----------------------------|---------------|---------------------------------------------------------------------------------------------------------------|
| POST /bots                 | `Adopt`       | `label` string, `persona` string, `venue` string, `bankrollCents` uint256, `maxBetCents` uint256, `mode` string, `issuedAt` uint256 |
| POST /bots (own character) | `AdoptCustom` | the six `Adopt` fields before `issuedAt`, then `displayName` string, `voice` string, `assets` string, `issuedAt` uint256 |
| POST /bots/{label}/retire  | `Retire`      | `label` string, `issuedAt` uint256                                                                            |
| POST /venues/derive        | `LinkDerive`  | `bot` string, `wallet` address, `subaccountId` uint256, `issuedAt` uint256                                    |
| POST /venues/binance       | `LinkBinance` | `bot` string, `apiKey` string, `issuedAt` uint256                                                             |
| POST /calls/{id}/follow    | `CallAction`  | `callId` string, `action` string (`follow`), `amountCents` uint256, `issuedAt` uint256                        |
| POST /calls/{id}/fade      | `CallAction`  | the same, with `action` = `fade`                                                                              |
| POST /den                  | `DenPost`     | `to` string, `text` string, `issuedAt` uint256                                                                |

How body fields map to struct fields:

- `issuedAt` is `auth.issued_at`.
- `callId` is the `{id}` in the URL. For `Retire`, `label` is the `{label}`
  in the URL.
- `POST /bots` is signed as `Adopt` when the body has none of `display_name`,
  `voice` and `assets`, and as `AdoptCustom` when it has at least one, so
  that the wallet shows the user what they wrote. In `AdoptCustom`,
  `displayName` and `voice` are the body's strings exactly as sent (the empty
  string when absent), and `assets` is the body's symbols joined with a comma
  in the order sent (`"BTC,ETH"`, the empty string when absent).
- Dollar amounts are signed as whole cents: `cents = floor(usd * 100 + 0.5)`,
  computed in double-precision floating point (JavaScript `Math.floor`,
  Python `math.floor`). Amounts in the body have at most two decimals; the
  backend rejects anything finer.
- `amountCents` is `0` when the body has no `amount_usd`.
- The Binance API secret is never signed and never shown in the wallet.

## What the backend checks

1. The address recovered from the signature equals `user`
   (`bad_signature`, HTTP 401).
2. `issued_at` is at most 300 seconds in the past and at most 60 seconds in
   the future (`expired_signature`, HTTP 401).
3. The same signature has not been used before (`replayed_signature`,
   HTTP 401). Sign again with a fresh `issued_at` to repeat an action.

The check runs with `MOCK=1` too.

## Test vector

`signing.vector.json` holds one signed message per struct. The signer is
account 0 of the public Hardhat and Anvil test mnemonic, which is known to
everyone and must never hold funds. It has nothing to do with BOT_MNEMONIC.
Signatures are deterministic, so Python (`eth_account`) and TypeScript
(`viem`) must both reproduce them byte for byte; both have been checked.
Keep a test for it on each side.

viem:

```ts
const signature = await walletClient.signTypedData({
  domain: { name: "DegenBot", version: "1", chainId: 11155111 },
  types: { DenPost: [
    { name: "to", type: "string" },
    { name: "text", type: "string" },
    { name: "issuedAt", type: "uint256" },
  ] },
  primaryType: "DenPost",
  message: { to: "chad", text: "Chad, is this the top?", issuedAt: 1796400000n },
});
```

## Remember this device

On the first bot action in a secure browser, the wallet can sign in for seven
days. The session covers Den messages and Follow/Fade orders within the bot's
limits. The management grant also covers adopting and retiring bots and managing
Derive testnet and Binance Demo links, including remembered Binance credentials.
Derive's own login and session-key registration are authorized separately on Derive.
**Forget this device** revokes the DegenBot session.

The Next.js route `POST /api/device?op=...` keeps the credential in a host-only,
HttpOnly, SameSite=Strict cookie per wallet. Production requires HTTPS and the
web origin in the backend's `CORS_ORIGINS`. The web server must be able to reach
`NEXT_PUBLIC_API_URL`. The proxy accepts same-origin JSON requests only.

`POST /device/challenge` accepts `{"user":"0x…","manage_bots":true}` for the
management grant. The server binds the scope to its five-minute challenge and
includes it in the signed message. Omitting the flag requests the original
chat and order grant. Login and status report `expires` and `manage_bots`.
Existing sessions retain their original permissions.

Management routes under `/device` mirror `/bots`, `/bots/{label}/retire`,
`/venues/derive`, `/venues/binance` and `/venues/binance/account`. Their JSON
bodies omit `auth`. All device actions require the matching wallet, origin,
active bearer token and a single-use UUID in `X-Request-Id`. They use the same
owner checks, bot limits and venue validation as the individually signed routes.

## Remember a Binance Demo account

The owner can opt in to saving one encrypted Demo key pair for other Binance bots
under the same wallet and configured test environments. The initial key comes
from Binance Demo API Management. Existing linked bots can also save their
current verified credentials. A new bot rechecks both products before it links.
Forgetting removes the reusable copy. Each linked bot retains its own credentials.

`POST /venues/binance/account` takes `user`, `auth`, `bot`, and `operation`.
The EIP-712 type is `BinanceAccount(string bot,string operation,string apiKey,uint256 issuedAt)`.
For `connect and remember`, send `api_key` and `api_secret` and sign the public key
in `apiKey`. Other operations use an empty signed key and omit the credentials.
The operation strings are `remember linked account`, `check connection`,
`use remembered account`, and `forget remembered account`. The response contains
`connected` and a human-readable `message`. A connection check reads the Spot
account and USD-M Futures balance. It places no orders. Device sessions require the management grant for these operations.
