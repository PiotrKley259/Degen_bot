"""A wallet's own trades and what they add up to.

A trade is a real testnet order placed for a user from a call: a follow, a fade, the
user's full-send bot trading its own call, or a call of a bot the user backs. Results
come from the fill prices the venue reported; fees and funding are not in them.
"""

from collections.abc import Callable, Mapping
from datetime import UTC, datetime
from typing import Any

from agents.api.models import (
    CurvePoint,
    Trade,
    TradeGroup,
    TradeGroups,
    TradesResponse,
    TradesSummary,
)

Row = Mapping[str, Any]
ACTIONS = ("follow", "fade", "auto", "back")


def _time(seconds: int) -> datetime:
    return datetime.fromtimestamp(seconds, UTC)


def pnl_usd(row: Row, price: float) -> float:
    """What the order made between its fill and `price`."""
    direction = 1 if row["side"] == "long" else -1
    notional = row["size"] * row["price"]
    return notional * (price / row["price"] - 1) * direction


def status(row: Row) -> str:
    if row["status"] != "placed":
        return "rejected"
    if row["closed_at"] is None:
        return "open"
    return "closed" if row["close_price"] else "close_failed"


def trade(row: Row, mark: float | None) -> Trade:
    """One row of the actions table as the API shows it. `mark` is the current price."""
    state = status(row)
    price = {"open": mark, "closed": row["close_price"]}.get(state)
    pnl = round(pnl_usd(row, price), 2) if price else None
    stake = row["amount_usd"]
    placed = state != "rejected"
    return Trade(
        id=row.get("id") or f"act_{row['seq']:06d}",
        call_id=row["call_id"],
        bot=row["bot"],
        action=row["action"],
        status=state,
        reason=row["close_error"] if state == "close_failed" else row["reason"],
        venue=row["venue"] if placed else None,
        instrument=row["instrument"] if placed else None,
        side=row["side"] if placed else None,
        leverage=max(1.0, row["leverage"]) if placed else None,
        amount_usd=stake or None,
        size=row["size"] if placed else None,
        entry_price=row["price"] if placed else None,
        notional_usd=row["notional_usd"] if placed else None,
        mark_price=mark if state == "open" else None,
        exit_price=row["close_price"] if state == "closed" else None,
        pnl_usd=pnl,
        return_pct=round(pnl / stake * 100, 2) if pnl is not None and stake else None,
        opened_at=_time(row["created_at"]),
        closed_at=_time(row["closed_at"]) if placed and row["closed_at"] else None,
    )


def summary(trades: list[Trade]) -> TradesSummary:
    placed = [t for t in trades if t.status != "rejected"]
    held = [t for t in placed if t.status == "open"]
    closed = [t for t in placed if t.status == "closed"]

    def total(items: list[Trade]) -> float:
        return round(sum(t.pnl_usd or 0.0 for t in items), 2)

    def group(action: str) -> TradeGroup:
        mine = [t for t in placed if t.action == action]
        done = [t for t in mine if t.status == "closed"]
        return TradeGroup(
            placed=len(mine),
            won=sum((t.pnl_usd or 0) > 0 for t in done),
            lost=sum((t.pnl_usd or 0) < 0 for t in done),
            pnl_usd=total(mine),
        )

    won = sum((t.pnl_usd or 0) > 0 for t in closed)
    return TradesSummary(
        placed=len(placed),
        open=len(held),
        closed=len(closed),
        won=won,
        lost=sum((t.pnl_usd or 0) < 0 for t in closed),
        win_rate_pct=round(won / len(closed) * 100, 1) if closed else None,
        at_stake_usd=round(sum(t.amount_usd or 0.0 for t in held), 2),
        realized_pnl_usd=total(closed),
        unrealized_pnl_usd=total(held),
        by_action=TradeGroups(**{action: group(action) for action in ACTIONS}),
    )


def curve(trades: list[Trade]) -> list[CurvePoint]:
    """Realized profit and loss summed over time, one point per closed trade."""
    points, running = [], 0.0
    closed = [t for t in trades if t.status == "closed" and t.closed_at]
    for t in sorted(closed, key=lambda t: (t.closed_at, t.id)):
        running += t.pnl_usd or 0.0
        points.append(CurvePoint(at=t.closed_at, pnl_usd=round(running, 2)))
    return points


def build(rows: list[Row], mark: Callable[[Row], float | None], now: datetime) -> TradesResponse:
    """`rows` newest first; `mark` gives the current price of an open row's instrument."""
    trades = [trade(row, mark(row) if status(row) == "open" else None) for row in rows]
    return TradesResponse(as_of=now, trades=trades, summary=summary(trades), curve=curve(trades))
