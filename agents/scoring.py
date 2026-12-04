"""The score that ranks the bots: return divided by max drawdown over seven days.

Let E_0 be the bot's equity at the start of the window (its bankroll if it was
born later) and E_1, ..., E_n the equity snapshots since, ending with now.

    return        r = (E_n / E_0 - 1) * 100
    max drawdown  d = max over i <= j of (E_i - E_j) / E_i * 100
    score           = r / max(d, DRAWDOWN_FLOOR)

Two edge cases the plain ratio handles badly:

- Zero drawdown. A bot that has not lost yet would score infinity, so the
  drawdown is floored at DRAWDOWN_FLOOR percent. The floor is small against
  the stops the bots use (1.5% of price and more, times leverage).
- Too few trades. One lucky trade is not a record: a bot is ranked only once
  it has made MIN_CALLS calls inside the window. Until then its score is null
  and it can be neither king nor retired.
"""

from dataclasses import dataclass

from agents.accounting import max_drawdown_pct

WINDOW_DAYS = 7
WINDOW_SECONDS = WINDOW_DAYS * 86400
DRAWDOWN_FLOOR = 0.5  # percent
MIN_CALLS = 3


@dataclass(frozen=True)
class Stats:
    score: float | None
    return_pct: float
    max_drawdown_pct: float
    trades: int  # calls closed inside the window
    qualified: bool

    def record(self, now: int) -> dict:
        """The degen-stats ENS record (shared/ens-records.md)."""
        return {
            "score": self.score,
            "ret": self.return_pct,
            "mdd": self.max_drawdown_pct,
            "trades": self.trades,
            "t": now,
        }


def compute(
    curve: list[tuple[int, float]], equity_now: float, bankroll: float, now: int,
    calls_in_window: int, closed_in_window: int,
) -> Stats:  # fmt: skip
    """`curve` is every (time, equity) snapshot of the bot, oldest first."""
    start = now - WINDOW_SECONDS
    before = [equity for ts, equity in curve if ts < start]
    baseline = before[-1] if before else bankroll
    inside = [equity for ts, equity in curve if start <= ts <= now]
    path = [baseline, *inside, equity_now]
    returned = (equity_now / baseline - 1) * 100 if baseline > 0 else 0.0
    drawdown = max_drawdown_pct(path)
    qualified = calls_in_window >= MIN_CALLS
    score = round(returned / max(drawdown, DRAWDOWN_FLOOR), 2) + 0.0 if qualified else None
    # `+ 0.0` turns a rounded -0.0 into 0.0.
    return Stats(score, round(returned, 2) + 0.0, round(drawdown, 2), closed_in_window, qualified)
