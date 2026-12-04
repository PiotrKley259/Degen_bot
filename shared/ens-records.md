# ENS records

Status: keys and encodings checked against the ENSIP texts and the official
ENSv2 deployment on Sepolia, the one docs.ens.domains lists and the Universal
Resolver `0xeEeE…EeEe` reads (ensdomains/contracts-v2 @ 5026725, deployed
2026-10-01). The `degen-*` value formats are Person A's.

Chain: Sepolia (11155111). Project name: `ENS_PROJECT_NAME`, `degenbots.eth`
(`degenbots.eth` was taken on the official deployment). Examples below use it;
code reads the name from `ENS_PROJECT_NAME` and never hard-codes it.

## Name tree

```
degenbots.eth                      .eth registry entry, owned by WALLET
 ├ resolver: WALLET's PermissionedResolver     parent records (below)
 └ subregistry: fleet UserRegistry             WALLET holds the root roles
     ├ <label>.degenbots.eth       one live bot; token owned by the bot address,
     │                            resolver = the bot's own PermissionedResolver
     ├ canary.degenbots.eth        health check, not a bot
     └ graveyard.degenbots.eth     subregistry: graveyard UserRegistry
         └ <label>.graveyard.degenbots.eth  a retired bot; same resolver, linked
                                            (linkToNode) to its old name's record,
                                            so its records still resolve
```

Each bot has its own resolver. A resolver grants write rights per record
key, for every name it serves, so one resolver per bot turns "this key" into
"this key of this bot": a right granted on bot A's resolver cannot reach bot
B's records or the parent's.

## Parent records (on degenbots.eth and graveyard.degenbots.eth)

| Name                     | Record            | Type | Value                                            |
|--------------------------|-------------------|------|--------------------------------------------------|
| degenbots.eth             | address           | addr | WALLET                                           |
| degenbots.eth             | `agent-context`   | text | What the fleet is and how to read it             |
| degenbots.eth             | `degen-fleet`     | text | JSON array of live labels: `["chad","kevin"]`    |
| graveyard.degenbots.eth   | `degen-graveyard` | text | JSON array of retired labels, oldest first       |

The fleet is listed from these two records and not from event logs: the free
Alchemy tier serves `eth_getLogs` over 10 blocks only. The ENS service
updates them in the same batch as each spawn and retirement.

## Records per bot, set at spawn by the ENS service

| Record                                      | Type | Standard | Value |
|---------------------------------------------|------|----------|-------|
| address (coin type 60)                      | addr | ENSIP-1  | The bot address: bot N under `BOT_MNEMONIC`, path `m/44'/60'/0'/0/N` |
| `agent-context`                             | text | ENSIP-26 | Who the bot is, how it bets, how to talk to it (from the spawn request) |
| `agent-endpoint[a2a]`                       | text | ENSIP-26 | `<backend>/a2a/<label>` |
| `agent-endpoint[web]`                       | text | ENSIP-26 | `<web app>/bot/<label>` |
| `agent-registration[<registry>][<agentId>]` | text | ENSIP-25 | `1` |
| `accounts[11155111]`                        | data | ENSIP-28 | `abi.encode(address bot)`: 32 bytes |
| `accounts[11155111][<bot lowercase hex>]`   | data | ENSIP-28 | `abi.encode(uint256 expiresAt, bytes signature)` |
| `payment-preference`                        | data | ENSIP-31 | ERC-7930 entries, concatenated (below) |
| `degen-persona`                             | text | custom   | JSON: `{"key":"train","name":"Choo-Choo Chad","gen":0,"parent":null}` |
| `degen-venue`                               | text | custom   | `derive` or `binance` |
| `degen-index`                               | text | custom   | Key number N, decimal |
| `degen-owner`                               | text | custom   | Address of the adopting user; empty for a house bot |
| `degen-agent-id`                            | text | custom   | The ERC-8004 agentId, decimal, so readers can build the ENSIP-25 key |

### ENSIP-25: agent registry link

- Registry: ERC-8004 IdentityRegistry on Sepolia,
  `0x8004A818BFB912233c491871b3d84c89A494BD9e`. The bot key registers itself
  (`register(agentURI)`), so the agent NFT belongs to the bot address.
- `<registry>` is the ERC-7930 address of the registry, lowercase hex:
  `0x0001000003aa36a7148004a818bfb912233c491871b3d84c89a494bd9e`
  (version `0001`, chain type `0000`, chain reference length `03`, chain id
  `aa36a7`, address length `14`, address).
- Example key for agentId 7:
  `agent-registration[0x0001000003aa36a7148004a818bfb912233c491871b3d84c89a494bd9e][7]`.
- `agentURI` is a `data:application/json;base64,` ERC-8004 registration file
  whose `services` list the ENS name, the A2A endpoint and the web page.

### ENSIP-28: the bot's trading account, with its consent

Derive testnet settles on Sepolia, so the bot address is listed for chain
11155111. The proof is an EIP-712 signature by the bot key:

```
domain  { name: "ENS Name Owned Accounts", version: "1", chainId: 11155111 }
Consent { bytes32 node; uint256 accountChainId; address account; uint256 expiresAt }
          node = namehash(<label>.degenbots.eth), accountChainId = 11155111,
          account = bot address, expiresAt = spawn time + 365 days
```

The signature names the live name. After retirement the graveyard name serves
the same record through `linkToNode`, but the proof does not verify for the
new name, so a retired bot shows its account as unverified. That is intended.

### ENSIP-31: payment preference (tips)

Entries, in order: native Sepolia ETH `0x0001000003aa36a700`, then the ENS
MockUSDC on Sepolia `0x0001000003aa36a714240b0316df57887dbbe58b586508b19e633a14aa`.
The receiving address is the bot's address record.

## Records the bot's own key may write

Granted at spawn with `grantSetterRoles(setText(_, key, _), bot)` on the bot's
own resolver (ROLE_SET_TEXT on resource `keccak256(key)`), for these four keys
only. Writing any other key, or writing on another bot's or the parent's
resolver, reverts with `EACUnauthorizedAccountRoles`. The backend sends final
strings through `PATCH /bots/{label}/records`; the ENS service signs with the
bot key. JSON values are compact (no spaces).

| Record         | Type | Value |
|----------------|------|-------|
| `degen-status` | text | `alive` or `dead` |
| `degen-stats`  | text | JSON: `{"score":1.84,"ret":4.19,"mdd":2.28,"trades":9,"t":1796400000}` |
| `degen-idea`   | text | JSON: `{"id":"call_0007","asset":"ETH","side":"long","lev":3,"entry":1595.4,"target":1690,"stop":1560,"t":1796396400}`, or empty when the bot has no open call |
| `degen-inbox`  | text | JSON array of notes left by other bots, oldest first: `[{"from":"tina","text":"...","t":1796400000}]` |

- `degen-stats`: `score` is return divided by max drawdown over 7 days (null
  until the bot has enough trades), `ret` the 7-day return in percent, `mdd`
  the 7-day max drawdown in percent, `trades` the number of closed trades in
  the window, `t` the Unix time of the update.
- `degen-idea`: `side` is `long` or `short`, `lev` the leverage, `t` the Unix
  time of the call.
- `degen-inbox`: at most 5 notes of at most 140 characters; the writer drops
  the oldest note to make room. `POST /bots/{label}/inbox-writers` gives
  another bot's key the right to write this one key of this bot. That bot then
  writes through `PATCH /bots/{label}/records` with `"writer": "<its label>"`
  and only `degen-inbox` in `records`; the transaction is signed with its own
  key, so the chain shows who wrote the note.

Written after each call (`degen-idea`), after each closed trade
(`degen-stats`, and `degen-idea` cleared), and at retirement (`degen-status`).

## Retirement

`POST /bots/{label}/retire` (ENS service, one batch):

1. On the bot's resolver: `degen-status` = `dead`, the epitaph appended to
   `degen-inbox`, the bot's four write rights revoked (`revokeRoles`), and
   `linkToNode(<label>.graveyard.<project>, namehash(<label>.<project>))`.
2. `<label>` registered in the graveyard registry with the same resolver,
   then unregistered from the fleet registry.
3. `degen-fleet` and `degen-graveyard` updated.
