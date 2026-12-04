# agents/: the bot backend

Python, FastAPI. Serves the backend API from `shared/api/` on port 8000 and
one A2A endpoint per bot. Owner: Person A.

Status: milestone M1, the skeleton. With `MOCK=1` it serves a fake fleet so
the web app can be built now. Without it nothing is faked: reads are empty
and writes answer 503 until the real bots arrive (M2 onwards).

## Run

From the repo root, with [uv](https://docs.astral.sh/uv/) installed:

```sh
uv sync --project agents
MOCK=1 uv run --project agents python -m agents     # fake data
uv run --project agents python -m agents            # real backend
```

Then open http://localhost:8000/docs. Settings come from `.env` at the repo
root; `.env.example` lists them. To accept a web app on another origin, set
`CORS_ORIGINS` (comma-separated).

## Test and lint

```sh
uv run --project agents pytest agents
uv run --project agents ruff check agents
uv run --project agents ruff format agents
```

`tests/test_contract.py` is the contract check: every schema in `shared/` is
valid, every example matches its schema, and every mock response matches the
schema of its endpoint.

## Layout

| Path              | What                                                          |
|-------------------|---------------------------------------------------------------|
| `__main__.py`     | `python -m agents`: starts the server                         |
| `app.py`          | FastAPI app, CORS, error bodies                               |
| `config.py`       | Settings from `.env`                                          |
| `api/models.py`   | Pydantic models mirroring `shared/api/`                       |
| `api/routes.py`   | REST endpoints                                                |
| `api/auth.py`     | EIP-712 check of signed writes (`shared/api/signing.md`)      |
| `api/a2a.py`      | Agent card and JSON-RPC `SendMessage` per bot (A2A 1.0)       |
| `backend/base.py` | The interface the routes call                                 |
| `backend/mock.py` | The fake fleet behind `MOCK=1`                                |
| `backend/live.py` | The real backend, empty for now                               |

## What the mock does

- Five house bots (the cast), ten calls with candles and receipts, the Degen
  Den thread for each call, a ranking with a king, and two dead Daves.
- Timestamps are relative to the moment the server starts; everything else is
  the same on every start. All links point to example.com.
- `POST /bots` adopts a bot for the signing wallet (one per wallet unless
  `MAX_BOTS_PER_USER` says otherwise), `POST /venues/*` links it, follow and
  fade return a fake order, `POST /den` returns a scripted reply. Changes live
  in memory and are lost on restart.
- Signatures are checked for real, so the web app's signing code is tested
  against the same check the real backend uses.
