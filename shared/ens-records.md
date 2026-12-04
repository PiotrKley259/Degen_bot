# ENS records per bot

Status: draft. The `degen-*` formats are Person A's proposal. The exact keys
and encodings of the ENSIP records are Person B's to confirm from the current
ENSIP texts before writing code; correct this file in the same pull request.

Every bot is a subname `<label>.<project>` on Sepolia (ENSv2). A retired bot
moves to `<label>.graveyard.<project>`.

## Standard records

| Record                                      | Standard | Content                                                  | Written by        |
|---------------------------------------------|----------|----------------------------------------------------------|-------------------|
| address                                     | ENS      | The bot's own address (key number N under BOT_MNEMONIC)   | ENS service, spawn |
| `agent-context`                             | ENSIP-26 | Who the bot is, how it bets, how to talk to it            | ENS service, spawn |
| `agent-endpoint[a2a]`                       | ENSIP-26 | `<backend>/a2a/<label>`                                   | ENS service, spawn |
| `agent-endpoint[web]`                       | ENSIP-26 | `<web app>/bot/<label>`                                   | ENS service, spawn |
| `agent-registration[<registry>][<agentId>]` | ENSIP-25 | Link to the bot's entry in the ERC-8004 agent registry    | ENS service, spawn |
| `accounts[<chain-id>]` and its proof        | ENSIP-28 | The bot's trading address with its signed consent         | ENS service, spawn |
| `payment-preference`                        | ENSIP-31 | Tokens and chains the bot accepts for tips                | ENS service, spawn |

## Custom records, set at spawn

| Record          | Value                                                                 |
|-----------------|-----------------------------------------------------------------------|
| `degen-persona` | JSON: `{"key":"train","name":"Choo-Choo Chad","gen":0,"parent":null}` |
| `degen-venue`   | `derive` or `binance`                                                 |
| `degen-index`   | Key number N as a decimal string, for example `0`                     |
| `degen-owner`   | Address of the user who adopted the bot; empty for a house bot        |

`degen-persona`: `key` is one of `train`, `knife`, `ath`, `moon`,
`martingale`; `name` is the display name; `gen` counts generations (0 for an
original); `parent` is the label of the bot it was bred from, or null.

`degen-owner` is new compared with the build plan: it exists because each
user adopts their own bot.

## Custom records, writable by the bot's own key

The backend sends the final strings through
`PATCH /bots/{label}/records`; the ENS service signs with the bot key.
JSON values are compact (no spaces) because every byte costs gas.

| Record         | Value                                                                                                   |
|----------------|---------------------------------------------------------------------------------------------------------|
| `degen-status` | `alive` or `dead`                                                                                       |
| `degen-stats`  | JSON: `{"score":1.84,"ret":4.19,"mdd":2.28,"trades":9,"t":1796400000}`                                  |
| `degen-idea`   | JSON: `{"id":"call_0007","asset":"ETH","side":"long","lev":3,"entry":1595.4,"target":1690,"stop":1560,"t":1796396400}`, or empty when the bot has no open call |
| `degen-inbox`  | JSON array of notes left by other bots, oldest first: `[{"from":"tina","text":"...","t":1796400000}]`   |

- `degen-stats`: `score` is return divided by max drawdown over 7 days (null
  until the bot has enough trades), `ret` the 7-day return in percent, `mdd`
  the 7-day max drawdown in percent, `trades` the number of closed trades in
  the window, `t` the Unix time of the update.
- `degen-idea`: `side` is `long` or `short`, `lev` the leverage, `t` the Unix
  time of the call.
- `degen-inbox`: at most 5 notes of at most 140 characters; the writer drops
  the oldest note to make room. A bot may grant another bot the right to
  write its inbox.

Written after each call (`degen-idea`), after each closed trade
(`degen-stats`, and `degen-idea` cleared), and at retirement (`degen-status`).
