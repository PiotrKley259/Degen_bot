"""SQLite storage. One file, one connection, plain SQL.

All access happens on the event-loop thread; the statements are small and
local, so they run synchronously. The lock only guards against accidental use
from a worker thread.
"""

import sqlite3
import threading
from collections.abc import Iterable, Sequence
from pathlib import Path
from typing import Any

SCHEMA = """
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
