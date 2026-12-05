"""Reads and writes of the bots' own data: bots, calls, den messages, equity."""

import json
from dataclasses import dataclass, field
from typing import Any

from agents.db import Store


@dataclass
class BotRow:
    label: str
    index: int
    display_name: str
    persona: str
    venue: str
    address: str
    owner: str | None = None
    linked: bool = False
    limits: dict[str, Any] | None = None
    status: str = "alive"
    mood: str = "calm"
    params: dict[str, Any] = field(default_factory=dict)
    state: dict[str, Any] = field(default_factory=dict)
    parent: str | None = None
    generation: int = 0
    born_at: int = 0
    updated_at: int = 0
    died_at: int | None = None
    epitaph: str | None = None
    successor: str | None = None
    final_score: float | None = None
    final_return_pct: float | None = None


@dataclass
class CallRow:
    id: str
    bot: str
    created_at: int
    status: str
    venue: str
    market: str
    asset: str
    instrument: str
    side: str
    leverage: float
    entry: float
    target: float
    stop: float
    bet_usd: float
    sentence: str
    receipts: dict[str, Any]
    announced: bool = True
    exit_price: float | None = None
    pnl_usd: float | None = None
    return_pct: float | None = None
    closed_at: int | None = None
    follows: int = 0
    fades: int = 0


@dataclass
class DenRow:
    id: str
    created_at: int
    author_kind: str
    author_label: str | None
    author_address: str | None
    to_label: str | None
    call_id: str | None
    kind: str
    stance: str | None
    text: str


def _bot(row) -> BotRow:
    return BotRow(
        label=row["label"],
        index=row["idx"],
        display_name=row["display_name"],
        persona=row["persona"],
        venue=row["venue"],
        address=row["address"],
        owner=row["owner"],
        linked=bool(row["linked"]),
        limits=json.loads(row["limits"]) if row["limits"] else None,
        status=row["status"],
        mood=row["mood"],
        params=json.loads(row["params"]),
        state=json.loads(row["state"]),
        parent=row["parent"],
        generation=row["generation"],
        born_at=row["born_at"],
        updated_at=row["updated_at"],
        died_at=row["died_at"],
        epitaph=row["epitaph"],
        successor=row["successor"],
        final_score=row["final_score"],
        final_return_pct=row["final_return_pct"],
    )


def _call(row) -> CallRow:
    return CallRow(
        id=row["id"],
        bot=row["bot"],
        created_at=row["created_at"],
        status=row["status"],
        venue=row["venue"],
        market=row["market"],
        asset=row["asset"],
        instrument=row["instrument"],
        side=row["side"],
        leverage=row["leverage"],
        entry=row["entry"],
        target=row["target"],
        stop=row["stop"],
        bet_usd=row["bet_usd"],
        sentence=row["sentence"],
        receipts=json.loads(row["receipts"]),
        announced=bool(row["announced"]),
        exit_price=row["exit_price"],
        pnl_usd=row["pnl_usd"],
        return_pct=row["return_pct"],
        closed_at=row["closed_at"],
        follows=row["follows"],
        fades=row["fades"],
    )


def _den(row) -> DenRow:
    return DenRow(
        id=f"msg_{row['seq']:06d}",
        created_at=row["created_at"],
        author_kind=row["author_kind"],
        author_label=row["author_label"],
        author_address=row["author_address"],
        to_label=row["to_label"],
        call_id=row["call_id"],
        kind=row["kind"],
        stance=row["stance"],
        text=row["text"],
    )


def _cursor(cursor: str | None) -> int | None:
    """Cursors are the sequence number of the last row of the previous page."""
    if cursor is None:
        return None
    if not cursor.isdigit():
        raise ValueError("Unknown cursor.")
    return int(cursor)


BOT_JSON = {"limits", "params", "state"}
BOT_COLUMNS = {
    "display_name", "owner", "linked", "limits", "status", "mood", "params", "state",
    "updated_at", "died_at", "epitaph", "successor", "final_score", "final_return_pct",
}  # fmt: skip


class Repo:
    def __init__(self, store: Store) -> None:
        self.store = store

    # ------------------------------------------------------------ bots

    def add_bot(self, bot: BotRow) -> None:
        self.store.execute(
            "INSERT INTO bots (label, idx, display_name, persona, venue, address, owner, linked,"
            " limits, status, mood, params, state, parent, generation, born_at, updated_at)"
            " VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
            (
                bot.label,
                bot.index,
                bot.display_name,
                bot.persona,
                bot.venue,
                bot.address,
                bot.owner,
                int(bot.linked),
                json.dumps(bot.limits) if bot.limits else None,
                bot.status,
                bot.mood,
                json.dumps(bot.params),
                json.dumps(bot.state),
                bot.parent,
                bot.generation,
                bot.born_at,
                bot.updated_at,
            ),  # fmt: skip
        )

    def bot(self, label: str) -> BotRow | None:
        row = self.store.one("SELECT * FROM bots WHERE label = ?", (label,))
        return _bot(row) if row else None

    def bots(self, status: str | None = "alive", owner: str | None = None) -> list[BotRow]:
        sql, params = "SELECT * FROM bots WHERE 1 = 1", []
        if status is not None:
            sql += " AND status = ?"
            params.append(status)
        if owner is not None:
            sql += " AND lower(owner) = ?"
            params.append(owner.lower())
        return [_bot(row) for row in self.store.query(sql + " ORDER BY idx", params)]

    def graves(self) -> list[BotRow]:
        rows = self.store.query("SELECT * FROM bots WHERE status = 'dead' ORDER BY died_at DESC")
        return [_bot(row) for row in rows]

    def update_bot(self, label: str, **fields: Any) -> None:
        unknown = set(fields) - BOT_COLUMNS
        if unknown:
            raise ValueError(f"Not a bot column: {sorted(unknown)}")
        values = [
            json.dumps(v) if k in BOT_JSON and v is not None else int(v) if k == "linked" else v
            for k, v in fields.items()
        ]
        assignments = ", ".join(f"{column} = ?" for column in fields)
        self.store.execute(f"UPDATE bots SET {assignments} WHERE label = ?", [*values, label])

    def next_index(self) -> int:
        row = self.store.one("SELECT COALESCE(MAX(idx), -1) + 1 FROM bots")
        return int(row[0])

    def label_taken(self, label: str) -> bool:
        return self.store.one("SELECT 1 FROM bots WHERE label = ?", (label,)) is not None

    # ------------------------------------------------------------ calls

    def add_call(self, call: CallRow) -> CallRow:
        """Insert a call; its id is assigned here."""
        cursor = self.store.execute(
            "INSERT INTO calls (bot, created_at, status, venue, market, asset, instrument, side,"
            " leverage, entry, target, stop, bet_usd, sentence, receipts, announced)"
            " VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
            (
                call.bot,
                call.created_at,
                call.status,
                call.venue,
                call.market,
                call.asset,
                call.instrument,
                call.side,
                call.leverage,
                call.entry,
                call.target,
                call.stop,
                call.bet_usd,
                call.sentence,
                json.dumps(call.receipts),
                int(call.announced),
            ),  # fmt: skip
        )
        call.id = f"call_{cursor.lastrowid:06d}"
        self.store.execute("UPDATE calls SET id = ? WHERE seq = ?", (call.id, cursor.lastrowid))
        return call

    def call(self, call_id: str) -> CallRow | None:
        row = self.store.one("SELECT * FROM calls WHERE id = ?", (call_id,))
        return _call(row) if row else None

    def open_calls(self, bot: str | None = None) -> list[CallRow]:
        sql, params = "SELECT * FROM calls WHERE status = 'open'", []
        if bot is not None:
            sql += " AND bot = ?"
            params.append(bot)
        return [_call(row) for row in self.store.query(sql + " ORDER BY seq", params)]

    def calls_of(self, bot: str, since: int = 0) -> list[CallRow]:
        rows = self.store.query(
            "SELECT * FROM calls WHERE bot = ? AND created_at >= ? ORDER BY seq", (bot, since)
        )
        return [_call(row) for row in rows]

    def closed_calls(self, bot: str, since: int = 0) -> list[CallRow]:
        rows = self.store.query(
            "SELECT * FROM calls WHERE bot = ? AND status != 'open' AND closed_at >= ?"
            " ORDER BY closed_at, seq",
            (bot, since),
        )
        return [_call(row) for row in rows]

    def last_call(self, bot: str) -> CallRow | None:
        row = self.store.one("SELECT * FROM calls WHERE bot = ? ORDER BY seq DESC LIMIT 1", (bot,))
        return _call(row) if row else None

    def last_announced_call(self, bot: str) -> CallRow | None:
        row = self.store.one(
            "SELECT * FROM calls WHERE bot = ? AND announced = 1 ORDER BY seq DESC LIMIT 1", (bot,)
        )
        return _call(row) if row else None

    def recent_sentences(self, bot: str, limit: int = 3) -> list[str]:
        """The bot's last announced sentences, newest first."""
        rows = self.store.query(
            "SELECT sentence FROM calls WHERE bot = ? AND announced = 1 ORDER BY seq DESC LIMIT ?",
            (bot, limit),
        )
        return [row[0] for row in rows]

    def announced_since(self, bot: str, since: int) -> int:
        row = self.store.one(
            "SELECT COUNT(*) FROM calls WHERE bot = ? AND announced = 1 AND created_at >= ?",
            (bot, since),
        )
        return int(row[0])

    def close_call(
        self, call_id: str, status: str, exit_price: float, pnl_usd: float, return_pct: float,
        closed_at: int,
    ) -> None:  # fmt: skip
        self.store.execute(
            "UPDATE calls SET status = ?, exit_price = ?, pnl_usd = ?, return_pct = ?,"
            " closed_at = ? WHERE id = ?",
            (status, exit_price, pnl_usd, return_pct, closed_at, call_id),
        )

    def count_action(self, call_id: str, action: str) -> None:
        column = "follows" if action == "follow" else "fades"
        self.store.execute(f"UPDATE calls SET {column} = {column} + 1 WHERE id = ?", (call_id,))

    def realized(self, bot: str) -> float:
        row = self.store.one(
            "SELECT COALESCE(SUM(pnl_usd), 0) FROM calls WHERE bot = ? AND status != 'open'", (bot,)
        )
        return float(row[0])

    def calls_page(
        self, bot: str | None, status: str | None, limit: int, cursor: str | None
    ) -> tuple[list[CallRow], str | None]:
        sql, params = "SELECT * FROM calls WHERE announced = 1", []
        if bot is not None:
            sql += " AND bot = ?"
            params.append(bot)
        if status is not None:
            sql += " AND status = ?"
            params.append(status)
        before = _cursor(cursor)
        if before is not None:
            sql += " AND seq < ?"
            params.append(before)
        rows = self.store.query(sql + " ORDER BY seq DESC LIMIT ?", [*params, limit + 1])
        page = rows[:limit]
        next_cursor = str(page[-1]["seq"]) if len(rows) > limit else None
        return [_call(row) for row in page], next_cursor

    # ------------------------------------------------------------ den

    def add_message(
        self, created_at: int, kind: str, text: str, *, author_label: str | None = None,
        author_address: str | None = None, to_label: str | None = None,
        call_id: str | None = None, stance: str | None = None,
    ) -> DenRow:  # fmt: skip
        author_kind = "bot" if author_label else "user"
        cursor = self.store.execute(
            "INSERT INTO den (created_at, author_kind, author_label, author_address, to_label,"
            " call_id, kind, stance, text) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
            (created_at, author_kind, author_label, author_address, to_label, call_id, kind,
             stance, text),
        )  # fmt: skip
        return DenRow(
            f"msg_{cursor.lastrowid:06d}", created_at, author_kind, author_label, author_address,
            to_label, call_id, kind, stance, text,
        )  # fmt: skip

    def den_page(
        self, bot: str | None, call_id: str | None, limit: int, cursor: str | None
    ) -> tuple[list[DenRow], str | None]:
        sql, params = "SELECT * FROM den WHERE 1 = 1", []
        if bot is not None:
            sql += " AND (author_label = ? OR to_label = ?)"
            params += [bot, bot]
        if call_id is not None:
            sql += " AND call_id = ?"
            params.append(call_id)
        before = _cursor(cursor)
        if before is not None:
            sql += " AND seq < ?"
            params.append(before)
        rows = self.store.query(sql + " ORDER BY seq DESC LIMIT ?", [*params, limit + 1])
        page = rows[:limit]
        next_cursor = str(page[-1]["seq"]) if len(rows) > limit else None
        return [_den(row) for row in page], next_cursor

    def user_chats_since(self, address: str, since: int) -> int:
        row = self.store.one(
            "SELECT COUNT(*) FROM den WHERE kind = 'chat' AND lower(author_address) = ?"
            " AND created_at >= ?",
            (address.lower(), since),
        )
        return int(row[0])

    # ------------------------------------------------------------ equity

    def add_equity(self, bot: str, ts: int, equity: float) -> None:
        self.store.execute("INSERT OR REPLACE INTO equity VALUES (?, ?, ?)", (bot, ts, equity))

    def equity_curve(self, bot: str, since: int = 0) -> list[tuple[int, float]]:
        rows = self.store.query(
            "SELECT ts, equity FROM equity WHERE bot = ? AND ts >= ? ORDER BY ts", (bot, since)
        )
        return [(row["ts"], row["equity"]) for row in rows]

    def last_equity_ts(self, bot: str) -> int:
        row = self.store.one("SELECT COALESCE(MAX(ts), 0) FROM equity WHERE bot = ?", (bot,))
        return int(row[0])

    # ------------------------------------------------------------ den extras

    def said_count(self, bot: str, kind: str) -> int:
        """How many messages of one kind (reaction, reply) a bot has in the den."""
        row = self.store.one(
            "SELECT COUNT(*) FROM den WHERE author_label = ? AND kind = ?", (bot, kind)
        )
        return int(row[0])

    def reactions(self, call_id: str) -> list[DenRow]:
        rows = self.store.query(
            "SELECT * FROM den WHERE call_id = ? AND kind = 'reaction' ORDER BY seq", (call_id,)
        )
        return [_den(row) for row in rows]

    def calls_made(self, bot: str, since: int) -> int:
        row = self.store.one(
            "SELECT COUNT(*) FROM calls WHERE bot = ? AND created_at >= ?", (bot, since)
        )
        return int(row[0])

    def closed_count(self, bot: str, since: int) -> int:
        row = self.store.one(
            "SELECT COUNT(*) FROM calls WHERE bot = ? AND status != 'open' AND closed_at >= ?",
            (bot, since),
        )
        return int(row[0])

    def inbox_granted(self, label: str, writer: str) -> bool:
        row = self.store.one(
            "SELECT 1 FROM inbox_grants WHERE label = ? AND writer = ?", (label, writer)
        )
        return row is not None

    def remember_inbox_grant(self, label: str, writer: str) -> None:
        self.store.execute("INSERT OR IGNORE INTO inbox_grants VALUES (?, ?)", (label, writer))

    # ------------------------------------------------------------ venue links

    def save_link(
        self, bot: str, venue: str, user: str, linked_at: int, *, wallet: str | None = None,
        subaccount_id: int | None = None, api_key_sealed: str | None = None,
        api_secret_sealed: str | None = None, can_withdraw: bool | None = None,
    ) -> None:  # fmt: skip
        self.store.execute(
            "INSERT OR REPLACE INTO links VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
            (
                bot,
                venue,
                user,
                wallet,
                subaccount_id,
                api_key_sealed,
                api_secret_sealed,
                None if can_withdraw is None else int(can_withdraw),
                linked_at,
            ),  # fmt: skip
        )

    def delete_link(self, bot: str) -> None:
        """Forget a bot's venue account, including the stored API key and secret."""
        self.store.execute("DELETE FROM links WHERE bot = ?", (bot,))
        self.store.execute("UPDATE bots SET linked = 0 WHERE label = ?", (bot,))

    def link(self, bot: str) -> dict[str, Any] | None:
        row = self.store.one("SELECT * FROM links WHERE bot = ?", (bot,))
        return dict(row) if row else None

    # ------------------------------------------------------------ wallet accounts and backings

    def save_account(
        self, user: str, venue: str, linked_at: int, bankroll_usd: float, max_bet_usd: float, *,
        wallet: str | None = None, subaccount_id: int | None = None,
        api_key_sealed: str | None = None, api_secret_sealed: str | None = None,
    ) -> None:  # fmt: skip
        self.store.execute(
            "INSERT OR REPLACE INTO accounts (user, venue, wallet, subaccount_id, api_key_sealed,"
            " api_secret_sealed, bankroll_usd, max_bet_usd, linked_at)"
            " VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
            (
                user.lower(), venue, wallet, subaccount_id, api_key_sealed, api_secret_sealed,
                bankroll_usd, max_bet_usd, linked_at,
            ),
        )  # fmt: skip

    def account(self, user: str, venue: str) -> dict[str, Any] | None:
        row = self.store.one(
            "SELECT * FROM accounts WHERE user = ? AND venue = ?", (user.lower(), venue)
        )
        return dict(row) if row else None

    def accounts(self, user: str) -> list[dict[str, Any]]:
        rows = self.store.query(
            "SELECT * FROM accounts WHERE user = ? ORDER BY venue", (user.lower(),)
        )
        return [dict(row) for row in rows]

    def delete_account(self, user: str, venue: str) -> None:
        """Forget a wallet's venue account, including the stored API key and secret."""
        self.store.execute(
            "DELETE FROM accounts WHERE user = ? AND venue = ?", (user.lower(), venue)
        )

    def open_account_actions(self, user: str, venue: str) -> list[dict[str, Any]]:
        """Orders still open on the wallet's own account (placed without a bot)."""
        rows = self.store.query(
            "SELECT * FROM actions WHERE lower(user) = ? AND venue = ? AND bot IS NULL"
            " AND status = 'placed' AND closed_at IS NULL ORDER BY seq",
            (user.lower(), venue),
        )
        return [dict(row) for row in rows]

    def save_backing(self, user: str, bot: str, stake_usd: float, created_at: int) -> None:
        self.store.execute(
            "INSERT OR REPLACE INTO backings (user, bot, stake_usd, created_at)"
            " VALUES (?, ?, ?, ?)",
            (user.lower(), bot, stake_usd, created_at),
        )

    def delete_backing(self, user: str, bot: str) -> None:
        self.store.execute("DELETE FROM backings WHERE user = ? AND bot = ?", (user.lower(), bot))

    def backings_of(self, user: str) -> list[dict[str, Any]]:
        rows = self.store.query(
            "SELECT * FROM backings WHERE user = ? ORDER BY created_at, bot", (user.lower(),)
        )
        return [dict(row) for row in rows]

    def backers(self, bot: str) -> list[dict[str, Any]]:
        rows = self.store.query(
            "SELECT * FROM backings WHERE bot = ? ORDER BY created_at, user", (bot,)
        )
        return [dict(row) for row in rows]

    # ------------------------------------------------------------ side bets

    def add_bet(
        self, created_at: int, call_id: str, bettor: str, on_bot: str, side: str,
        stake_usd: float, odds: float,
    ) -> bool:  # fmt: skip
        """False when this bot already has a bet on the call."""
        cursor = self.store.execute(
            "INSERT OR IGNORE INTO bets (created_at, call_id, bettor, on_bot, side, stake_usd,"
            " odds) VALUES (?, ?, ?, ?, ?, ?, ?)",
            (created_at, call_id, bettor, on_bot, side, stake_usd, odds),
        )
        return bool(cursor.rowcount)

    def open_bets(self, call_id: str) -> list[dict[str, Any]]:
        rows = self.store.query(
            "SELECT * FROM bets WHERE call_id = ? AND status = 'open' ORDER BY seq", (call_id,)
        )
        return [dict(row) for row in rows]

    def settle_bet(self, seq: int, status: str, pnl_usd: float, settled_at: int) -> None:
        self.store.execute(
            "UPDATE bets SET status = ?, pnl_usd = ?, settled_at = ? WHERE seq = ?",
            (status, pnl_usd, settled_at, seq),
        )

    def bets_realized(self, bot: str) -> float:
        """What the bot's settled side bets made, in USD."""
        row = self.store.one(
            "SELECT COALESCE(SUM(pnl_usd), 0) FROM bets WHERE bettor = ? AND status != 'open'",
            (bot,),
        )
        return float(row[0])

    def bets(
        self, bot: str | None = None, call_id: str | None = None, limit: int = 100
    ) -> list[dict[str, Any]]:
        """Newest first. `bot`: the bets it placed and the bets on its calls."""
        sql, params = "SELECT * FROM bets WHERE 1 = 1", []
        if bot is not None:
            sql += " AND (bettor = ? OR on_bot = ?)"
            params += [bot, bot]
        if call_id is not None:
            sql += " AND call_id = ?"
            params.append(call_id)
        rows = self.store.query(sql + " ORDER BY seq DESC LIMIT ?", [*params, limit])
        return [dict(row) for row in rows]

    # ------------------------------------------------------------ actions

    def add_action(self, created_at: int, call_id: str, action: str, user: str, **fields) -> str:
        columns = ["created_at", "call_id", "action", "user", *fields]
        marks = ", ".join("?" for _ in columns)
        cursor = self.store.execute(
            f"INSERT INTO actions ({', '.join(columns)}) VALUES ({marks})",
            [created_at, call_id, action, user, *fields.values()],
        )
        return f"act_{cursor.lastrowid:06d}"

    def open_actions(self, call_id: str) -> list[dict[str, Any]]:
        rows = self.store.query(
            "SELECT * FROM actions WHERE call_id = ? AND status = 'placed' AND closed_at IS NULL"
            " ORDER BY seq",
            (call_id,),
        )
        return [dict(row) for row in rows]

    def actions_of_user(self, user: str, limit: int = 500) -> list[dict[str, Any]]:
        """Every order asked for this wallet, placed or refused, newest first."""
        rows = self.store.query(
            "SELECT * FROM actions WHERE lower(user) = ? ORDER BY seq DESC LIMIT ?",
            (user.lower(), limit),
        )
        return [dict(row) for row in rows]

    def open_actions_of(self, bot: str) -> list[dict[str, Any]]:
        """Real orders a bot placed for its owner that are still open."""
        rows = self.store.query(
            "SELECT * FROM actions WHERE bot = ? AND status = 'placed' AND closed_at IS NULL"
            " ORDER BY seq",
            (bot,),
        )
        return [dict(row) for row in rows]

    def close_action(
        self, seq: int, closed_at: int, *, price: float | None = None,
        order_id: str | None = None, error: str | None = None,
    ) -> None:  # fmt: skip
        self.store.execute(
            "UPDATE actions SET closed_at = ?, close_price = ?, close_order_id = ?,"
            " close_error = ? WHERE seq = ?",
            (closed_at, price, order_id, error, seq),
        )

    def exposure(self, user: str) -> float:
        """USD the user has at stake in orders that are still open."""
        row = self.store.one(
            "SELECT COALESCE(SUM(amount_usd), 0) FROM actions WHERE lower(user) = ?"
            " AND status = 'placed' AND closed_at IS NULL",
            (user.lower(),),
        )
        return float(row[0])

    def has_acted(self, call_id: str, user: str) -> bool:
        row = self.store.one(
            "SELECT 1 FROM actions WHERE call_id = ? AND lower(user) = ? AND status = 'placed'",
            (call_id, user.lower()),
        )
        return row is not None

    # ------------------------------------------------------------ llm log

    def log_llm(
        self, ts: int, bot: str | None, purpose: str, model: str, input_tokens: int,
        output_tokens: int, cost_usd: float, ok: bool,
    ) -> None:  # fmt: skip
        self.store.execute(
            "INSERT INTO llm_calls (ts, bot, purpose, model, input_tokens, output_tokens,"
            " cost_usd, ok) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
            (ts, bot, purpose, model, input_tokens, output_tokens, cost_usd, int(ok)),
        )

    def llm_cost_since(self, since: int) -> float:
        row = self.store.one(
            "SELECT COALESCE(SUM(cost_usd), 0) FROM llm_calls WHERE ts >= ?", (since,)
        )
        return float(row[0])

    def llm_totals(self, since: int) -> list[dict[str, Any]]:
        rows = self.store.query(
            "SELECT COALESCE(bot, '') AS bot, COUNT(*) AS requests, SUM(input_tokens) AS input,"
            " SUM(output_tokens) AS output, SUM(cost_usd) AS cost, SUM(1 - ok) AS failed"
            " FROM llm_calls WHERE ts >= ? GROUP BY bot ORDER BY cost DESC",
            (since,),
        )
        return [dict(row) for row in rows]
