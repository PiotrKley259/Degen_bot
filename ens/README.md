# ens/: the DegenBot ENS service

A small HTTP service (TypeScript, viem, Hono) that gives every DegenBot an
ENSv2 subname on Sepolia and keeps its records up to date. The backend in
`agents/` is its only client; the web app reads ENS directly and never calls it.

- Contract: `shared/ens/*.schema.json` and `shared/ens-records.md`
- Commands: the Commands section of the repo-root `CLAUDE.md`
- Needs **Node 20.12 or newer** (it reads the repo-root `.env` with
  `process.loadEnvFile`)

## What it does

| Endpoint                          | What happens on Sepolia                                          |
| --------------------------------- | ---------------------------------------------------------------- |
| `POST /bots`                      | `<label>.<project>`: bot resolver with every record, ERC-8004 agent, per-key write grants for the bot key. Idempotent and converging |
| `PATCH /bots/{label}/records`     | the bot key (or a granted writer) writes `degen-*` records       |
| `POST /bots/{label}/inbox-writers`| lets another bot write this bot's `degen-inbox`                  |
| `POST /bots/{label}/retire`       | status dead, write grants revoked, name moves to `<label>.graveyard.<project>` |
| `GET /bots`                       | the fleet as any ENS client resolves it                          |
| `GET /bots/{label}/verify`        | address, ENSIP-25, ENSIP-28, ENSIP-31 and status checks          |

## Running it on the VM

The service listens on **127.0.0.1 only** (`ENS_SERVICE_HOST`, port
`ENS_SERVICE_PORT`, default 8787). Keep it off the internet: it signs
transactions with the operator key. Set `ENS_SERVICE_TOKEN` to require a
bearer token as well.

1. Install Node 20.12 or newer for the user that runs the service.
2. Put the repo-root `.env` in place (see `.env.example`). The service needs
   `SEPOLIA_RPC_URL`, `ENS_OWNER_PRIVATE_KEY`, `WALLET`, `BOT_MNEMONIC` and
   `ENS_PROJECT_NAME`.
3. Once per project name: `cd ens && npm ci && npm run setup` (idempotent; it
   registers the project name, the fleet and graveyard registries and the
   canary).
4. Install the units, ENS first:

   ```
   sudo ens/deploy/install.sh        # degenbot-ens.service
   sudo agents/deploy/install.sh     # degenbot-agents.service, which wants degenbot-ens
   ```

   The order is not strict: the backend retries until this service answers.
5. Logs: `journalctl -u degenbot-ens -f`. Health: `curl http://127.0.0.1:8787/health`.

`ens/deploy/install.sh [user]` runs `npm ci`, writes
`/etc/systemd/system/degenbot-ens.service` from `ens/deploy/degenbot-ens.service`
(filling in the user, the repository path and the path to `node`), then enables
and restarts it. Run it again after pulling new code.
