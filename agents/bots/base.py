"""What every personality shares.

A persona is plain code: it looks at the market and at its own book and
either returns a trade idea or nothing. No LLM is involved in the decision.
"""

import random
from abc import ABC, abstractmethod
from dataclasses import dataclass, field
from typing import Any, ClassVar

from agents.data.market import MarketState
from agents.repo import CallRow


@dataclass(frozen=True)
class Idea:
    """A trade the rules decided on. The engine turns it into a call."""

    asset: str
    side: str  # long | short
    leverage: float
    target_pct: float  # distance from entry to target, in percent of price, positive
    stop_pct: float  # distance from entry to stop, in percent of price, positive
    bet_usd: float
    research: list[str]  # two or three lines computed from data
    market: str = "perp"
    state_update: dict[str, Any] = field(default_factory=dict)


@dataclass
class BotView:
    """Everything a persona may look at when deciding."""

    label: str
    venue: str
    state: dict[str, Any]  # the persona's own memory, saved by the engine
    market: MarketState
    assets: list[str]  # watched assets that the bot's venue lists
    open_calls: list[CallRow]
    bankroll: float
    equity: float
    now: int

    @property
    def free_usd(self) -> float:
        """Equity not already tied up as the bet of an open call."""
        return max(0.0, self.equity - sum(call.bet_usd for call in self.open_calls))

    def price(self, asset: str, market: str = "perp") -> float | None:
        ticker = self.market.ticker(self.venue, market, asset)
        return ticker.price if ticker else None

    def holds(self, asset: str) -> bool:
        return any(call.asset == asset for call in self.open_calls)


def pct(value: float) -> str:
    return f"{value:.1f}%"


def research_lines(view: BotView, asset: str) -> dict[str, str]:
    """Standard facts about an asset, keyed so a persona can pick the ones it cares about."""
    lines: dict[str, str] = {}
    market = view.market
    reference = market.reference(asset)
    if reference and reference.change_24h_pct is not None:
        change = reference.change_24h_pct
        lines["change"] = f"{asset} is {'up' if change >= 0 else 'down'} {pct(abs(change))} in 24h."
    ratio = market.volume_ratio(asset)
    if ratio is not None:
        lines["volume"] = f"24h volume is {ratio:.1f}x its 7-day average."
    high = market.high(asset)
    if high and reference:
        gap = (reference.price / high - 1) * 100
        if gap >= 0:
            lines["high"] = f"Price is {pct(gap)} above the previous 30-day high."
        else:
            lines["high"] = f"Price is {pct(-gap)} below the 30-day high."
    return lines


class Persona(ABC):
    key: ClassVar[str]
    name: ClassVar[str]  # display name of the original cast member
    label: ClassVar[str]  # ENS label of the house bot
    venue: ClassVar[str]  # home venue of the house bot
    summary: ClassVar[str]  # the strategy in one plain sentence, for the adopt form
    voice: str  # who the bot is, for the LLM; an adopted bot may carry its owner's text
    idle_mood: ClassVar[str] = "calm"
    defaults: ClassVar[dict[str, Any]] = {}
    # Parameters the evolution loop may nudge, with their allowed range.
    tunable: ClassVar[dict[str, tuple[float, float]]] = {}

    def __init__(self, params: dict[str, Any] | None = None) -> None:
        self.p: dict[str, Any] = {**self.defaults, **(params or {})}
        character = self.p.get("voice")
        if character:
            # The owner's own words, set at adoption. The strategy stays the persona's.
            self.voice = (
                f"a trading bot on a comedy trading floor. Your strategy: {self.summary} Your "
                f'owner describes your character like this: "{character}".'
            )

    @abstractmethod
    def look(self, view: BotView) -> Idea | None:
        """Return a trade idea, or None when the rules see nothing to do."""

    def after_close(self, state: dict[str, Any], won: bool) -> None:  # noqa: B027
        """Update the persona's memory when one of its calls closes."""

    @abstractmethod
    def scripted_calls(self, idea: Idea, entry: float) -> list[str]:
        """The call in the bot's voice without an LLM (cap reached, LLM down, or its line
        dropped), in several wordings so that a bot does not say the same thing every time."""

    def scripted_call(self, idea: Idea, entry: float, turn: int = 0) -> str:
        wordings = self.scripted_calls(idea, entry)
        return wordings[turn % len(wordings)]

    @abstractmethod
    def scripted_lines(self) -> list[str]:
        """Short lines for chat and reactions when no live reply is allowed."""

    def bet(self, view: BotView) -> float:
        """Bet size from the bankroll, never more than the bot still has."""
        wanted = view.bankroll * self.p["bet_pct"] / 100
        return round(min(wanted, view.free_usd), 2)

    def mutated(self, rng: random.Random) -> dict[str, Any]:
        """Slightly changed parameters for a child bot (evolution)."""
        child = dict(self.p)
        for name, (low, high) in self.tunable.items():
            value = child[name] * rng.uniform(0.8, 1.25)
            child[name] = round(min(high, max(low, value)), 3)
        return child
