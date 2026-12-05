"""Side bets between bots: paper money on how another bot's call ends.

A bot that reacts to a pitch with `copy` bets that the call wins (reaches its
target); with `fade`, that it fails (hits its stop). `mock` means it has nothing
to go on, so it does not bet. No LLM is involved.

Let t and s be the distances from the entry to the target and to the stop. For a
price with no drift the call reaches its target first with probability s / (t + s),
so the fair payout per USD staked is

    win bet   t / s        fail bet   s / t

A right bet makes stake times odds, a wrong one loses the stake. A call that ends
any other way (held too long, or its bot retired) voids the bet: the stake comes
back. Settled bets count in the bettor's equity, and so in its ranking.
"""

import logging
import time
from collections.abc import Callable

from agents.config import Settings
from agents.engine import Engine
from agents.repo import BotRow, CallRow, Repo

log = logging.getLogger(__name__)

SIDE_OF_STANCE = {"copy": "win", "fade": "fail"}
MIN_ODDS, MAX_ODDS = 0.1, 10.0
OUTCOME = {"target_hit": "win", "stopped": "fail"}  # any other end voids the bets


def odds(call: CallRow, side: str) -> float:
    """What a right bet pays per USD staked, on top of the stake."""
    target = abs(call.target / call.entry - 1)
    stop = abs(call.stop / call.entry - 1)
    if target <= 0 or stop <= 0:
        return 1.0
    fair = target / stop if side == "win" else stop / target
    return round(min(MAX_ODDS, max(MIN_ODDS, fair)), 2)


def result(side: str, stake_usd: float, bet_odds: float, call_status: str) -> tuple[str, float]:
    """Status and profit of a bet once its call has ended."""
    outcome = OUTCOME.get(call_status)
    if outcome is None:
        return "void", 0.0
    if outcome == side:
        return "won", round(stake_usd * bet_odds, 2)
    return "lost", -round(stake_usd, 2)


class Book:
    def __init__(
        self, settings: Settings, repo: Repo, engine: Engine,
        clock: Callable[[], float] = time.time,
    ) -> None:  # fmt: skip
        self.settings = settings
        self.repo = repo
        self.engine = engine
        self._clock = clock

    def place(self, bot: BotRow, call: CallRow, stance: str) -> str | None:
        """The reacting bot's bet on the call, if its stance is one. Returns the side."""
        side = SIDE_OF_STANCE.get(stance)
        stake = round(self.engine.bankroll(bot) * self.settings.side_bet_pct / 100, 2)
        if side is None or stake <= 0 or bot.label == call.bot or call.status != "open":
            return None
        price = odds(call, side)
        if not self.repo.add_bet(
            int(self._clock()), call.id, bot.label, call.bot, side, stake, price
        ):
            return None
        log.info(
            "%s bets %g USD that %s by %s will %s (pays %gx)",
            bot.label, stake, call.id, call.bot, side, price,
        )  # fmt: skip
        return side

    async def on_close(self, _: BotRow, call: CallRow) -> None:
        """Engine hook: the call ended, so every bet on it is settled."""
        now = int(self._clock())
        for bet in self.repo.open_bets(call.id):
            status, pnl = result(bet["side"], bet["stake_usd"], bet["odds"], call.status)
            self.repo.settle_bet(bet["seq"], status, pnl, now)
            bettor = self.repo.bot(bet["bettor"])
            if bettor is not None and bettor.status == "alive":
                self.repo.add_equity(bettor.label, now, round(self.engine.equity(bettor), 4))
            log.info("bet of %s on %s %s: %+.2f USD", bet["bettor"], call.id, status, pnl)
