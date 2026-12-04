"""Paper accounting of calls: one formula for every bot and both venues.

A call is a position of `bet_usd` margin at `leverage`. Its profit is the
price move times the notional, and it can lose at most the bet (the position
is liquidated there). Rankings use these numbers, so house bots and adopted
bots are measured the same way whether or not real testnet orders follow.
"""

from agents.repo import CallRow


def direction(side: str) -> int:
    return 1 if side == "long" else -1


def levels(entry: float, side: str, target_pct: float, stop_pct: float) -> tuple[float, float]:
    """Target and stop prices for an entry; the percentages are positive distances."""
    sign = direction(side)
    return (
        round_price(entry * (1 + sign * target_pct / 100)),
        round_price(entry * (1 - sign * stop_pct / 100)),
    )


def round_price(price: float) -> float:
    """Six significant digits: enough for BTC and for DOGE."""
    return float(f"{price:.6g}")


def pnl_usd(call: CallRow, price: float) -> float:
    move = (price / call.entry - 1) * direction(call.side)
    return max(-call.bet_usd, call.bet_usd * call.leverage * move)


def return_pct(call: CallRow, price: float) -> float:
    """Return on the bet, leverage included."""
    return pnl_usd(call, price) / call.bet_usd * 100


def size(call: CallRow) -> float:
    """Position size in units of the asset."""
    return call.bet_usd * call.leverage / call.entry


def exit_status(call: CallRow, price: float, now: int, max_hold_hours: float) -> str | None:
    """Why the call closes at this price, or None while it stays open."""
    sign = direction(call.side)
    if (price - call.target) * sign >= 0:
        return "target_hit"
    if (price - call.stop) * sign <= 0 or pnl_usd(call, price) <= -call.bet_usd:
        return "stopped"
    if max_hold_hours > 0 and now - call.created_at >= max_hold_hours * 3600:
        return "closed"
    return None


def max_drawdown_pct(curve: list[float]) -> float:
    """Largest fall from a running peak, in percent of that peak."""
    peak, worst = float("-inf"), 0.0
    for value in curve:
        peak = max(peak, value)
        if peak > 0:
            worst = max(worst, (peak - value) / peak * 100)
    return worst
