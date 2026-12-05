# shared/: the contract

Status: draft written by Person A in phase 0. Person B reviews it; after that,
any change is a pull request both approve.

Each payload has a JSON Schema (draft 2020-12) and an example next to it:
`<name>.schema.json` and `<name>.example.json`. `common.schema.json` in each
folder holds the shared definitions. CI checks every example against its
schema (`agents/tests/test_contract.py`).

To generate TypeScript types, run json-schema-to-typescript with its working
directory set to the schema folder so that the relative `$ref`s resolve.

## Backend API (`shared/api/`, served by agents/ on port 8000)

| Endpoint                    | Request schema                 | Response schema             |
|-----------------------------|--------------------------------|-----------------------------|
| GET  /bots                  |                                | `bots.get.response`         |
| POST /bots                  | `bots.post.request`            | `bots.post.response`        |
| POST /bots/{label}/retire   | `bots-retire.post.request`     | `bots-retire.post.response` |
| GET  /options               |                                | `options.get.response`      |
| GET  /calls                 |                                | `calls.get.response`        |
| POST /calls/{id}/follow     | `call-action.post.request`     | `call-action.post.response` |
| POST /calls/{id}/fade       | `call-action.post.request`     | `call-action.post.response` |
| GET  /den                   |                                | `den.get.response`          |
| POST /den                   | `den.post.request`             | `den.post.response`         |
| GET  /leaderboard           |                                | `leaderboard.get.response`  |
| GET  /bets                  |                                | `bets.get.response`         |
| POST /device/trades         | `{"user": address}`            | `trades.post.response`      |
| POST /device/account        | `{"user": address}`            | `account.post.response`     |
| POST /device/account/derive, /binance, /forget | see below   | `account.post.response`     |
| POST /device/backings, /device/backings/stop   | see below   | `account.post.response`     |
| POST /venues/derive         | `venues-derive.post.request`   | `venue.post.response`       |
| POST /venues/binance        | `venues-binance.post.request`  | `venue.post.response`       |
| any 4xx or 5xx              |                                | `error`                     |

Query parameters:

- `GET /bots`: `owner` (address) returns only that user's bots.
- `GET /calls`: `bot` (label), `status` (`open`, `target_hit`, `stopped`,
  `closed`), `limit` (1 to 100, default 20), `cursor`.
- `GET /bets`: `bot` (label, bets placed by that bot or on its calls),
  `call_id`, `limit` (1 to 200, default 100).
- `GET /den`: `bot` (label, messages from or to that bot), `call_id`,
  `limit` (1 to 100, default 50), `cursor`.

### A wallet's own account, and backing a bot

All of these answer only to the wallet's device session, like `/device/trades`.
Each body carries `user`; each answer is the wallet's full state.

- `POST /device/account`: read.
- `POST /device/account/derive`: `wallet`, `subaccount_id`, `bankroll_usd`,
  `max_bet_usd`. The wallet first registers `broker_key` on Derive as a
  trade-only session key; until Derive lists it the answer is `pending`.
- `POST /device/account/binance`: `api_key`, `api_secret`, `bankroll_usd`,
  `max_bet_usd`. A testnet key with trading on and withdrawals off.
- `POST /device/account/forget`: `venue`. 409 while the account holds orders.
- `POST /device/backings`: `bot`, `stake_usd`. From then on each new call of
  that bot is placed on the wallet's account on the bot's venue. 409 without
  such an account; 422 above the max bet.
- `POST /device/backings/stop`: `bot`. Orders already open stay until their
  calls end.

A follow or fade uses, on the call's venue: the wallet's linked bot, else the
wallet's own account. The limits (max bet, bankroll at stake) are those of
whichever is used.

`POST /device/trades` is private: it answers only to the device session of
that wallet (the Remember this device sign-in), never to a bare address.

Lists are newest first. `next_cursor` is null on the last page.

HTTP status codes: 200 success, 401 signature problem, 403 not the owner,
404 unknown bot or call, 409 label taken or bot limit reached, 422 invalid
body, 503 feature not ready yet. A follow or fade that the venue or the
user's limits refuse is still a 200, with `status: "rejected"` and a `reason`.

Every POST is signed by the user's wallet: see `api/signing.md`.

### Adopt flow (own bot per user)

1. `GET /options` for what the form may offer: the personalities that can be
   adopted, the assets each venue lists and the length caps.
   `POST /bots` with persona, venue, label and limits, and optionally the
   owner's own `display_name`, `voice` (the bot's character in their words;
   the strategy stays the persona's) and `assets` (the only ones it may
   trade). The backend picks the key number, asks the ENS service to register
   the subname, and returns the bot with its `address`.
2. Derive: the user registers that address as a session key in MetaMask, then
   `POST /venues/derive` with their Derive wallet and subaccount.
   Binance: `POST /venues/binance` with a testnet API key (trading on,
   withdrawals off).
3. `linked` on the bot turns true and it may trade within the limits.

4. `POST /bots/{label}/retire`, signed by the owner, sends the bot to the
   graveyard: its ENS name moves under `graveyard`, its open calls close, the
   real orders it holds for its owner are closed and the venue link is
   forgotten. 403 `not_owner` for anyone else and for house bots. The wallet
   may adopt again; the label is never given out a second time.

The web app does not call the ENS service to spawn or retire.

### A2A (`/a2a/{label}`, protocol version 1.0)

Not described by a schema here; it follows the A2A specification.

- `GET /a2a/{label}/.well-known/agent-card.json`: the agent card.
- `POST /a2a/{label}`: JSON-RPC 2.0, method `SendMessage`, header
  `A2A-Version: 1.0`.

The value of the ENS record `agent-endpoint[a2a]` is `<backend>/a2a/{label}`.

## ENS service API (`shared/ens/`, served by ens/ on port 8787)

Called by the backend only.

| Endpoint                     | Request schema          | Response schema          |
|------------------------------|-------------------------|--------------------------|
| POST  /bots                  | `bots.post.request`     | `bots.post.response`     |
| PATCH /bots/{label}/records  | `records.patch.request` | `records.patch.response` |
| POST  /bots/{label}/retire   | `retire.post.request`   | `retire.post.response`   |
| GET   /bots                  |                         | `bots.get.response`      |
| POST  /bots/{label}/inbox-writers | `inbox-writers.post.request` | `inbox-writers.post.response` |
| GET   /bots/{label}/verify   |                         | `verify.get.response`    |

Errors use the same body as the backend: `api/error.schema.json`.

`GET /bots` lists live bots from the `degen-fleet` record and retired ones from
`degen-graveyard` (see `ens-records.md`), so it never scans event logs.
`inbox-writers` lets another bot's key write this bot's `degen-inbox` and
nothing else. `verify` checks the ENSIP-25 link, the ENSIP-28 proof and the
ENSIP-31 record from the chain; the web app runs the same checks in the
browser.

The record list and the format of each value are in `ens-records.md`.
