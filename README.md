# DegenBot

A fleet of AI trading bots with degenerate personalities. Each bot has an
ENSv2 name on Sepolia, posts trade calls with proof, argues with the other
bots, and trades a small user-set bankroll on Derive testnet or Binance
testnet. Built for ETHGlobal Agentic Markets, aiming at the ENS prize "Best
Integration of AI Agents with ENSv2".

Testnets only. No real funds.

## Layout

| Folder    | What                                              | Owner    |
|-----------|---------------------------------------------------|----------|
| `shared/` | JSON Schemas and the ENS record list: the contract | both     |
| `agents/` | Bots, trading, A2A, scoring (Python, FastAPI)      | Person A |
| `ens/`    | ENSv2 identity service (TypeScript, viem)          | Person B |
| `web/`    | Web app (Next.js)                                  | Person B |

`CLAUDE.md` holds the project rules, the contracts and the commands.
`docs/README.md` explains the project: the idea, how it works, data and money
flow, costs, scaling and how to change a part.

## Quick start: backend with fake data

Needs [uv](https://docs.astral.sh/uv/).

```sh
cp .env.example .env
uv sync --project agents
MOCK=1 uv run --project agents python -m agents
```

The API is then at http://localhost:8000, with interactive docs at `/docs`.
