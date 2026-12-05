# DegenBot

Hackathon project for ETHGlobal Agentic Markets. Target prize: ENS "Best Integration of AI Agents with ENSv2".

DegenBot is a fleet of AI trading bots with funny, degenerate personalities.
Currently, each bot has an ENSv2 subname on Sepolia, but the overall project can be easily switched to mainnet. Bots are active 24/7 on an always-on server: they watch the market, they write a live sentence every time they see a
trade idea, and talk to each other over A2A. A suggestion comes based on charts analysis,
Reddit posts, or the bot's own research, and the bot trades a small user-set
amount on its home venue: Derive or Binance. Bots are
ranked by return divided by max drawdown; the best is the King of
Degenerates, the worst is retired and replaced.

Each user adopts their own bot. Five basic bots (mentioned below) have no
owner and are there from the start.

## Layout and owners

- shared/   JSON Schemas for the API, plus ens-records.md. The contract.
- agents/   Python 3.11+, FastAPI. Owner: Person A.
- ens/      TypeScript, viem, small HTTP service. Owner: Person B.
- web/      Next.js, wagmi, RainbowKit. Owner: Person B.

Work only inside the folders of the person you are helping. If a task needs
a change in shared/ or in the other person's folder, stop and propose it as
a separate pull request for the other person to approve.

Two Claude Code sessions may share one checkout. Never run git checkout,
git switch, git stash, git reset or git add -A in a folder the other session
uses: work on your branch in your own git worktree and stage explicit paths.

## Project rules

- We start with testnets only: Sepolia, Derive testnet, Binance testnet. Therefore we don't use real funds.
- Free tiers and open-source dependencies only, with one paid exception:
  open-weight LLMs on Hugging Face, called through Inference Providers
  with a PRO account (HF_TOKEN, HF_MODEL).
- Secrets are placed in .env (git-ignored). Add every new variable name to
  .env.example with an empty value. Do not print or commit secret values.
- Nothing hard-coded: the list of bots comes from ENS, numbers come from
  the backend.
- Schema first: change shared/ before changing code that depends on it,
  and keep an example payload next to each schema.
- Look things up instead of recalling them. Contract addresses, method
  names and SDK calls for ENSv2, the ENSIPs and Derive change often. Read
  the current docs before writing code that uses them:
    ENSv2: https://docs.ens.domains/ensv2/overview (and /llms-full.txt)
    ENSIP-25, 26, 28, 31: https://docs.ens.domains/ensip/25 (26, 28, 31)
    Derive: https://docs.derive.xyz/llms-full.txt and /openapi.json
    Derive Python SDK: https://github.com/derivexyz/derive-py
    A2A: https://a2a-protocol.org/latest/specification/
- Small pull requests on branches a/<topic> or b/<topic>. Conventional
  commit messages. CI must pass before merge.
- Bot voices are funny and self-mocking. No slurs, no sexual content, no
  claims of guaranteed profit. Numbers, risk and buttons should stay plain.

## Bot runtime and cost rules

- Market watching is plain code on a loop; checking prices uses no LLM.
- The LLM is called only on an event: a trade idea, a reaction to another
  bot's idea, a receipt summary, or a user message.
- Caps come from .env: MAX_IDEAS_PER_BOT_HOUR, MAX_REACTIONS_PER_IDEA,
  MAX_USER_CHAT_PER_DAY, MAX_BOTS_PER_USER. Over a cap, the bot stays quiet
  or uses a short scripted line.
- Generated text is stored once and served to every user.
- Every LLM call is logged with model, input and output tokens, and
  estimated cost. GET /admin/costs shows today's totals.
- The bot loop, A2A endpoints and scheduler run as one service with
  auto-restart on the always-on VM.

## Contracts

The schemas in shared/ are the source of truth; shared/README.md maps each
endpoint to its schema and example files.

Backend API (agents/, port 8000), schemas in shared/api/:
- GET  /bots                     live state per bot; ?owner=0x... filters
- POST /bots                     adopt: spawn the user's own bot
- GET  /calls
- POST /calls/{id}/follow, POST /calls/{id}/fade
- GET  /den, POST /den
- GET  /leaderboard
- POST /venues/derive, POST /venues/binance
- /a2a/{label}  (A2A endpoint of one bot)

Signed writes: every POST body carries the user's address and an EIP-712
signature over the action. The scheme and a test vector that both languages
must reproduce are in shared/api/signing.md and signing.vector.json.

Spawning goes through the backend: the web app calls POST /bots, and the
backend calls the ENS service. The web app never calls the ENS service to
create or retire a bot.

A2A (version 1.0): GET /a2a/{label}/.well-known/agent-card.json returns the
agent card; POST /a2a/{label} is the JSON-RPC binding (SendMessage) and needs
the header A2A-Version: 1.0. The URL published in agent-endpoint[a2a] is
<backend>/a2a/{label}.

ENS service API (ens/, port 8787), schemas in shared/ens/:
- POST  /bots                    register subname, write all records
- PATCH /bots/{label}/records    update degen-* records with the bot key
- POST  /bots/{label}/retire     status dead, move under graveyard
- GET   /bots                    fleet read from chain

ENS records per bot (full list in shared/ens-records.md):
- address record: the bot address
- agent-context, agent-endpoint[a2a], agent-endpoint[web]   (ENSIP-26)
- agent-registration[<registry>][<agentId>]                 (ENSIP-25)
- accounts[<chain-id>] and its proof record                 (ENSIP-28)
- payment-preference                                        (ENSIP-31)
- degen-persona, degen-venue, degen-index     set at spawn
- degen-status, degen-stats, degen-idea, degen-inbox   bot-writable

Bot keys: BOT_MNEMONIC in .env, created by Person B and passed to Person A
privately. Bot number N uses the standard Ethereum
derivation path with address index N. N is stored in degen-index. Python
and TypeScript must derive the same address for the same N; keep a test
for this on both sides.

## Cast

- Choo-Choo Chad (train): buys what pumped today. Loud gym bro.
- Knife Catcher Kevin (knife): buys what is down 50%. Nervous, hopeful.
- Top Signal Tina (ath): shorts new highs with small size. Smug, dry.
- Moon Mommy (moon): buys and holds forever. Sweet, never worried.
- Double-or-Nothing Dave (martingale): doubles after each loss. Exists
  to die and populate the graveyard.

## Commands

Each owner adds the run, test and lint commands for their folder here as
soon as the skeleton exists.

agents/ (Person A), run from the repo root, needs uv:
- Install:      uv sync --project agents
- Run (mock):   MOCK=1 uv run --project agents python -m agents
- Run (real):   uv run --project agents python -m agents
- Test:         uv run --project agents pytest agents
- Lint:         uv run --project agents ruff check agents
- Format:       uv run --project agents ruff format agents
- Live tests:   RUN_LIVE=1 uv run --project agents pytest agents/tests/test_live_sources.py agents/tests/test_live_venues.py
                (real testnet APIs; places and closes small testnet orders)
- Without ENS:  ENS_MOCK=1 uv run --project agents python -m agents
                (real market and LLM, fleet kept in memory, nothing written to Sepolia)
- API docs:     http://localhost:8000/docs while the server runs
- Health:       curl -s http://127.0.0.1:8000/health   (503 when a background task died)
- LLM costs:    curl -s http://127.0.0.1:8000/admin/costs
- Deploy (VM):  sudo agents/deploy/install.sh   (again after every git pull)
- Logs (VM):    journalctl -u degenbot-agents -f
- Restart (VM): sudo systemctl restart degenbot-agents
- Retire a bot: uv run --project agents python -m agents retire <label>
                (on the machine the backend runs on; moves the ENS name under the
                 graveyard. RETIRED_PERSONAS in .env switches a personality off)

ens/ (Person B), run inside ens/, needs Node 20.12 or newer:
- Install:      npm ci
- Test:         npm test          (offline: ENSIP vectors, bot key path, HTTP API)
- Typecheck:    npm run typecheck
- Setup:        npm run setup -- --dry-run   (simulates, sends nothing)
                npm run setup     (project name, fleet and graveyard registries,
                                   canary; idempotent; needs ENS_OWNER_PRIVATE_KEY)
- Service:      npm start         (http://127.0.0.1:8787, ENS_SERVICE_PORT)
- Read-back:    npm run m1:read
- Deploy (VM):  sudo ens/deploy/install.sh   (systemd unit degenbot-ens, 127.0.0.1;
                                   run before agents/deploy/install.sh; see ens/README.md)
- E2E:          against a throwaway name and high key numbers, never the real fleet:
                ENS_PROJECT_NAME=degenbots-test.eth npm run setup
                ENS_PROJECT_NAME=degenbots-test.eth ENS_SERVICE_PORT=8788 npm start
                ENS_SERVICE_URL=http://127.0.0.1:8788 npm run e2e -- --first-index 1000
- ENS ABIs:     npm run sync:deployments  (regenerates src/deployments/sepolia.ts
                from the contracts-v2 commit that docs.ens.domains pins for the
                official Sepolia deployment, the one the Universal Resolver
                0xeeee...eeee reads; contracts-v2 main's deployments/sepolia is
                an older deployment that ENS clients do not see)

web/ (Person B), run inside web/, needs Node 20.12 or newer:
- Install:      npm ci
- Dev:          npm run dev       (http://localhost:3000; reads the repo-root .env;
                                   backend at NEXT_PUBLIC_API_URL, default :8000)
- Check:        npm run check     (ENS copies and API types in sync, typecheck, tests)
- Build:        npm run build && npm start
- ENS code:     npm run sync:ens  (copies the browser-safe modules of ens/src into
                                   lib/ens; edit ens/src, never lib/ens)
- API types:    npm run gen:types (lib/api-types.ts from shared/api)
- 3D people:    npm run people -- <folder with the five pose models>
                (rebuilds public/models/people.glb and crowd.glb: merged,
                 simplified, tintable copies of the businessman models)
