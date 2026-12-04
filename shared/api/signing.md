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
| POST /venues/derive        | `LinkDerive`  | `bot` string, `wallet` address, `subaccountId` uint256, `issuedAt` uint256                                    |
| POST /venues/binance       | `LinkBinance` | `bot` string, `apiKey` string, `issuedAt` uint256                                                             |
| POST /calls/{id}/follow    | `CallAction`  | `callId` string, `action` string (`follow`), `amountCents` uint256, `issuedAt` uint256                        |
| POST /calls/{id}/fade      | `CallAction`  | the same, with `action` = `fade`                                                                              |
| POST /den                  | `DenPost`     | `to` string, `text` string, `issuedAt` uint256                                                                |

How body fields map to struct fields:

- `issuedAt` is `auth.issued_at`.
- `callId` is the `{id}` in the URL.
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
