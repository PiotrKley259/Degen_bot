"""Ranking and evolution.

The ranking orders the live bots by score (agents/scoring.py). Once every
EVOLUTION_HOURS the worst ranked house bot is retired through the ENS service
and a child of the best bot takes its place: same personality, parameters
changed a little. Bots that users adopted are ranked but never retired.
"""

import asyncio
import logging
import random
import re
import time
from collections.abc import Callable
from dataclasses import dataclass

from agents import scoring
from agents.bots import CAST, persona_for
from agents.bots import voice as voices
from agents.config import Settings
from agents.engine import Engine
from agents.ens.client import EnsError
from agents.fleet import NOTE_CHARS, Fleet
from agents.repo import BotRow, Repo

log = logging.getLogger(__name__)

CHECK_SECONDS = 300.0
TABLE_TTL = 5.0
NUMERALS = ["", "I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X"]


@dataclass(frozen=True)
class Standing:
    score: float | None = None
    rank: int | None = None
    is_king: bool = False


@dataclass(frozen=True)
class Row:
    rank: int
    bot: BotRow
    stats: scoring.Stats


def numeral(n: int) -> str:
    return NUMERALS[n] if n < len(NUMERALS) else str(n)


class Evolution:
    def __init__(
        self,
        settings: Settings,
        repo: Repo,
        engine: Engine,
        fleet: Fleet,
        clock: Callable[[], float] = time.time,
        rng: random.Random | None = None,
    ) -> None:
        self.settings = settings
        self.repo = repo
        self.engine = engine
        self.fleet = fleet
        self._clock = clock
        self._rng = rng or random.Random()
        self._table: list[Row] = []
        self._table_at = float("-inf")

    # ------------------------------------------------------------ ranking

    def table(self, fresh: bool = False) -> list[Row]:
        """Live bots, best first: ranked bots by score, then the ones with too few trades."""
        now = self._clock()
        if fresh or not 0 <= now - self._table_at < TABLE_TTL:
            scored = [(bot, self.fleet.stats_of(bot)) for bot in self.repo.bots()]
            scored.sort(
                key=lambda pair: (
                    pair[1].score is None,
                    -(pair[1].score or 0.0),
                    -pair[1].return_pct,
                    pair[0].index,
                )
            )
            self._table = [Row(i, bot, stats) for i, (bot, stats) in enumerate(scored, start=1)]
            self._table_at = now
        return self._table

    def king(self) -> str | None:
        """The best ranked bot. Nobody is king before somebody has a score."""
        table = self.table()
        return table[0].bot.label if table and table[0].stats.score is not None else None

    def standing(self, label: str) -> Standing:
        king = self.king()
        for row in self.table():
            if row.bot.label == label:
                return Standing(row.stats.score, row.rank, label == king)
        return Standing()

    # ------------------------------------------------------------ evolution

    @property
    def interval(self) -> float:
        return self.settings.evolution_hours * 3600

    def next_due(self) -> float | None:
        """When the next retirement may happen: one interval after the last one, or
        after the oldest house bot started."""
        house = [bot for bot in self.repo.bots() if bot.owner is None]
        if self.interval <= 0 or not house:
            return None
        marks = [min(bot.born_at for bot in house)]
        marks += [grave.died_at for grave in self.repo.graves() if grave.died_at]
        return max(marks) + self.interval

    def condemned(self) -> Row | None:
        """The house bot to retire now, if any.

        It must be ranked (enough trades for a score) and at least one interval
        old, and another ranked bot must stand above it: a fleet does not retire
        its only ranked bot.
        """
        now = self._clock()
        ranked = [row for row in self.table(fresh=True) if row.stats.score is not None]
        candidates = [
            row
            for row in ranked
            if row.bot.owner is None and now - row.bot.born_at >= self.interval
        ]
        if len(ranked) < 2 or not candidates:
            return None
        worst = candidates[-1]
        return worst if worst.rank != ranked[0].rank else None

    def _epitaph(self, row: Row) -> str:
        persona = persona_for(row.bot.persona, row.bot.params)
        text = (
            f"{row.stats.return_pct:+.1f}% in the final week over {row.stats.trades} closed "
            f"trades. {voices.scripted_line(persona, row.bot.label)}"
        )
        return text if len(text) <= NOTE_CHARS else text[: NOTE_CHARS - 1].rstrip() + "…"

    async def retire(self, row: Row) -> bool:
        """The evolution loop's own retirement: a failure on ENS is tried again later."""
        try:
            await self.bury(row.bot, self._epitaph(row))
        except EnsError as exc:
            log.warning("retiring %s failed on ENS, will retry: %s", row.bot.label, exc)
            return False
        return True

    async def bury(self, bot: BotRow, epitaph: str) -> BotRow:
        """ENS first: a bot is dead locally only once its name has moved to the graveyard.
        Raises EnsError, with nothing changed, when ENS cannot do it."""
        epitaph = epitaph if len(epitaph) <= NOTE_CHARS else epitaph[: NOTE_CHARS - 1] + "…"
        name = await self.fleet.retire(bot.label, epitaph)
        async with self.engine.lock:  # not while the bot loop is in the middle of a round
            now = int(self._clock())
            current = self.repo.bot(bot.label) or bot
            await self.engine.close_all(current, now)
            current = self.repo.bot(bot.label) or bot
            final = self.fleet.stats_of(current)
            self.repo.update_bot(
                bot.label,
                status="dead",
                died_at=now,
                updated_at=now,
                epitaph=epitaph,
                final_score=final.score,
                final_return_pct=final.return_pct,
                state={**current.state, "ens_name": name},
            )
        self._table_at = float("-inf")
        log.info("%s is retired (%s): %s", bot.label, name, epitaph)
        return self.repo.bot(bot.label) or bot

    @property
    def seats(self) -> int:
        """How many house bots the floor keeps: one per personality still in use."""
        retired = self.settings.retired_persona_list
        return len([persona for persona in CAST if persona.key not in retired])

    def _child_label(self, parent: BotRow) -> tuple[str, str]:
        """chad -> chad-2 "Choo-Choo Chad II", chad-2 -> chad-3, ... Labels are never reused."""
        root = re.sub(r"-\d+$", "", parent.label)
        number = 2
        while self.repo.label_taken(f"{root}-{number}"):
            number += 1
        base = re.sub(r" [IVX]+$| \d+$", "", parent.display_name)
        return f"{root}-{number}", f"{base} {numeral(number)}"

    async def breed(self) -> BotRow | None:
        """Fill one empty house seat with a child of the best bot."""
        table = self.table(fresh=True)
        house = [row for row in table if row.bot.owner is None]
        retired = self.settings.retired_persona_list
        parents = [row.bot for row in table if row.bot.persona not in retired]
        if len(house) >= self.seats or not parents:
            return None
        parent = parents[0]  # the best bot whose personality is still in use
        persona = persona_for(parent.persona, parent.params)
        params = persona.mutated(self._rng)
        for own in ("voice", "assets"):  # what an owner wrote for their bot is not inherited
            if own not in persona.defaults:
                params.pop(own, None)
        label, display_name = self._child_label(parent)
        try:
            child = await self.fleet.spawn_child(parent, label, display_name, params)
        except EnsError as exc:
            log.warning("spawning %s failed on ENS, will retry: %s", label, exc)
            return None
        for grave in self.repo.graves():
            if grave.owner is None and grave.successor is None:
                self.repo.update_bot(grave.label, successor=child.label)
                break  # the most recent death without a successor
        self._table_at = float("-inf")
        changed = {k: (persona.p[k], v) for k, v in params.items() if persona.p[k] != v}
        log.info("%s is born, child of %s; parameters changed: %s", label, parent.label, changed)
        return child

    async def tick(self) -> None:
        if self.interval <= 0 or not self.fleet.synced:
            return
        due = self.next_due()
        if due is not None and self._clock() >= due:
            row = self.condemned()
            if row is not None:
                await self.retire(row)
        while await self.breed() is not None:
            pass

    async def run(self) -> None:
        while True:
            try:
                await self.tick()
            except Exception:
                log.exception("evolution round failed")
            await asyncio.sleep(CHECK_SECONDS)
