"""SQLite storage. One file, one connection, plain SQL.

All access happens on the event-loop thread; the statements are small and
local, so they run synchronously. The lock only guards against accidental use
from a worker thread.
"""

import sqlite3
import threading
from collections.abc import Iterable, Sequence
from contextlib import contextmanager
from pathlib import Path
from typing import Any

SCHEMA = """
CREATE TABLE IF NOT EXISTS device_sessions (
    digest TEXT PRIMARY KEY,
    owner TEXT NOT NULL,
    origin TEXT NOT NULL,
    issued INTEGER NOT NULL,
    expires INTEGER NOT NULL,
    active INTEGER NOT NULL DEFAULT 0,
    manage_bots INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS device_expiry ON device_sessions(expires);
CREATE TABLE IF NOT EXISTS device_actions (
    session TEXT NOT NULL REFERENCES device_sessions(digest) ON DELETE CASCADE,
    request_id TEXT NOT NULL,
    PRIMARY KEY (session, request_id)
) WITHOUT ROWID;

CREATE TABLE IF NOT EXISTS ticks (
    venue TEXT NOT NULL,
    market TEXT NOT NULL,
    asset TEXT NOT NULL,
    ts INTEGER NOT NULL,
    price REAL NOT NULL,
    change_24h_pct REAL,
    volume_24h_usd REAL,
    PRIMARY KEY (venue, market, asset, ts)
) WITHOUT ROWID;

CREATE TABLE IF NOT EXISTS bars (
    venue TEXT NOT NULL,
    market TEXT NOT NULL,
    asset TEXT NOT NULL,
    interval TEXT NOT NULL,
    t INTEGER NOT NULL,
    o REAL NOT NULL,
    h REAL NOT NULL,
    l REAL NOT NULL,
    c REAL NOT NULL,
    v REAL NOT NULL,
    PRIMARY KEY (venue, market, asset, interval, t)
) WITHOUT ROWID;

CREATE TABLE IF NOT EXISTS bots (
    label TEXT PRIMARY KEY,
    idx INTEGER NOT NULL UNIQUE,
    display_name TEXT NOT NULL,
    persona TEXT NOT NULL,
    venue TEXT NOT NULL,
    address TEXT NOT NULL,
    owner TEXT,
    linked INTEGER NOT NULL DEFAULT 0,
    limits TEXT,
    status TEXT NOT NULL DEFAULT 'alive',
    mood TEXT NOT NULL DEFAULT 'calm',
    params TEXT NOT NULL DEFAULT '{}',
    state TEXT NOT NULL DEFAULT '{}',
    parent TEXT,
    generation INTEGER NOT NULL DEFAULT 0,
    born_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    died_at INTEGER,
    epitaph TEXT,
    successor TEXT,
    final_score REAL,
    final_return_pct REAL
);

CREATE TABLE IF NOT EXISTS calls (
    seq INTEGER PRIMARY KEY AUTOINCREMENT,
    id TEXT UNIQUE,
    bot TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    status TEXT NOT NULL,
    venue TEXT NOT NULL,
    market TEXT NOT NULL,
    asset TEXT NOT NULL,
    instrument TEXT NOT NULL,
    side TEXT NOT NULL,
    leverage REAL NOT NULL,
    entry REAL NOT NULL,
    target REAL NOT NULL,
    stop REAL NOT NULL,
    bet_usd REAL NOT NULL,
    sentence TEXT NOT NULL,
    receipts TEXT NOT NULL,
    announced INTEGER NOT NULL DEFAULT 1,
    exit_price REAL,
    pnl_usd REAL,
    return_pct REAL,
    closed_at INTEGER,
    follows INTEGER NOT NULL DEFAULT 0,
    fades INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS calls_bot ON calls (bot, status);

CREATE TABLE IF NOT EXISTS den (
    seq INTEGER PRIMARY KEY AUTOINCREMENT,
    created_at INTEGER NOT NULL,
    author_kind TEXT NOT NULL,
    author_label TEXT,
    author_address TEXT,
    to_label TEXT,
    call_id TEXT,
    kind TEXT NOT NULL,
    stance TEXT,
    text TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS den_call ON den (call_id);

CREATE TABLE IF NOT EXISTS equity (
    bot TEXT NOT NULL,
    ts INTEGER NOT NULL,
    equity REAL NOT NULL,
    PRIMARY KEY (bot, ts)
) WITHOUT ROWID;

CREATE TABLE IF NOT EXISTS llm_calls (
    seq INTEGER PRIMARY KEY AUTOINCREMENT,
    ts INTEGER NOT NULL,
    bot TEXT,
    purpose TEXT NOT NULL,
    model TEXT NOT NULL,
    input_tokens INTEGER NOT NULL,
    output_tokens INTEGER NOT NULL,
    cost_usd REAL NOT NULL,
    ok INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS llm_calls_ts ON llm_calls (ts);

-- A wallet's own venue account, for following, fading and backing without a bot of its own.
-- Derive: the floor broker's key is the session key. Binance: credentials sealed (agents/vault.py).
CREATE TABLE IF NOT EXISTS accounts (
    user TEXT NOT NULL,
    venue TEXT NOT NULL,
    wallet TEXT,
    subaccount_id INTEGER,
    api_key_sealed TEXT,
    api_secret_sealed TEXT,
    bankroll_usd REAL NOT NULL,
    max_bet_usd REAL NOT NULL,
    linked_at INTEGER NOT NULL,
    PRIMARY KEY (user, venue)
) WITHOUT ROWID;

-- A wallet backs a bot: each new call of that bot is mirrored onto the wallet's account.
CREATE TABLE IF NOT EXISTS backings (
    user TEXT NOT NULL,
    bot TEXT NOT NULL,
    stake_usd REAL NOT NULL,
    created_at INTEGER NOT NULL,
    PRIMARY KEY (user, bot)
) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS backings_bot ON backings (bot);

-- Side bets between bots: paper money staked on how another bot's call ends.
CREATE TABLE IF NOT EXISTS bets (
    seq INTEGER PRIMARY KEY AUTOINCREMENT,
    call_id TEXT NOT NULL,
    bettor TEXT NOT NULL,
    on_bot TEXT NOT NULL,
    side TEXT NOT NULL,
    stake_usd REAL NOT NULL,
    odds REAL NOT NULL,
    status TEXT NOT NULL DEFAULT 'open',
    pnl_usd REAL,
    created_at INTEGER NOT NULL,
    settled_at INTEGER,
    UNIQUE (call_id, bettor)
);
CREATE INDEX IF NOT EXISTS bets_bettor ON bets (bettor, status);

-- Rights already granted on ENS: `writer` may write the degen-inbox of `label`.
CREATE TABLE IF NOT EXISTS inbox_grants (
    label TEXT NOT NULL,
    writer TEXT NOT NULL,
    PRIMARY KEY (label, writer)
) WITHOUT ROWID;

-- A user's venue account linked to their bot. Credentials are sealed (agents/vault.py).
CREATE TABLE IF NOT EXISTS binance_accounts (
    owner TEXT PRIMARY KEY COLLATE NOCASE,
    spot_url TEXT NOT NULL,
    futures_url TEXT NOT NULL,
    api_key_sealed TEXT NOT NULL,
    api_secret_sealed TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS links (
    bot TEXT PRIMARY KEY,
    venue TEXT NOT NULL,
    user TEXT NOT NULL,
    wallet TEXT,
    subaccount_id INTEGER,
    api_key_sealed TEXT,
    api_secret_sealed TEXT,
    can_withdraw INTEGER,
    linked_at INTEGER NOT NULL
);

-- Real testnet orders placed for a user from a call: follows, fades and full-send trades.
CREATE TABLE IF NOT EXISTS actions (
    seq INTEGER PRIMARY KEY AUTOINCREMENT,
    call_id TEXT NOT NULL,
    bot TEXT,
    action TEXT NOT NULL,
    user TEXT NOT NULL,
    status TEXT NOT NULL,
    reason TEXT,
    amount_usd REAL,
    venue TEXT,
    market TEXT,
    instrument TEXT,
    side TEXT,
    size REAL,
    price REAL,
    notional_usd REAL,
    leverage REAL,
    venue_order_id TEXT,
    subaccount_id INTEGER,
    created_at INTEGER NOT NULL,
    closed_at INTEGER,
    close_price REAL,
    close_order_id TEXT,
    close_error TEXT
);
CREATE INDEX IF NOT EXISTS actions_call ON actions (call_id, status);
"""


class Store:
    def __init__(self, path: Path | str) -> None:
        self.path = str(path)
        if self.path != ":memory:":
            Path(self.path).parent.mkdir(parents=True, exist_ok=True)
        self._db = sqlite3.connect(self.path, check_same_thread=False, isolation_level=None)
        self._db.row_factory = sqlite3.Row
        self._lock = threading.RLock()
        self._db.execute("PRAGMA journal_mode=WAL")
        self._db.execute("PRAGMA synchronous=NORMAL")
        self._db.execute("PRAGMA foreign_keys=ON")
        self.script(SCHEMA)
        # Remember the opening account for future closes.
        with self.transaction():
            columns = self.query("PRAGMA table_info(actions)")
            if not any(column["name"] == "subaccount_id" for column in columns):
                self.execute("ALTER TABLE actions ADD COLUMN subaccount_id INTEGER")
        # Old sessions and pending challenges keep the original chat/order scope.
        with self.transaction():
            columns = self.query("PRAGMA table_info(device_sessions)")
            if not any(column["name"] == "manage_bots" for column in columns):
                self.execute(
                    "ALTER TABLE device_sessions ADD COLUMN manage_bots INTEGER NOT NULL DEFAULT 0"
                )

    @contextmanager
    def transaction(self):
        """Group synchronous writes into one commit."""
        with self._lock:
            self._db.execute("BEGIN IMMEDIATE")
            try:
                yield
                self._db.execute("COMMIT")
            except BaseException:
                self._db.execute("ROLLBACK")
                raise

    def script(self, sql: str) -> None:
        with self._lock:
            self._db.executescript(sql)

    def execute(self, sql: str, params: Sequence[Any] = ()) -> sqlite3.Cursor:
        with self._lock:
            return self._db.execute(sql, params)

    def executemany(self, sql: str, rows: Iterable[Sequence[Any]]) -> None:
        with self._lock:
            self._db.execute("BEGIN")
            try:
                self._db.executemany(sql, rows)
                self._db.execute("COMMIT")
            except BaseException:
                self._db.execute("ROLLBACK")
                raise

    def query(self, sql: str, params: Sequence[Any] = ()) -> list[sqlite3.Row]:
        with self._lock:
            return self._db.execute(sql, params).fetchall()

    def one(self, sql: str, params: Sequence[Any] = ()) -> sqlite3.Row | None:
        with self._lock:
            return self._db.execute(sql, params).fetchone()

    def close(self) -> None:
        with self._lock:
            self._db.close()
