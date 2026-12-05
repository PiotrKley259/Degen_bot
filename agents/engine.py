"""The bot loop: every market update, each bot marks its open calls and may make a new one.

The decision is rule code (agents/bots). The LLM is called only after the
rules produced an idea: once for the sentence, once for the receipt summary.
"""

import asyncio
import logging
import re
import time
from collections.abc import Awaitable, Callable
from dataclasses import replace
from typing import Any

from agents import accounting
from agents.bots import persona_for
from agents.bots import voice as voices
from agents.bots.base import BotView, Idea, Persona
from agents.config import Settings
from agents.data.market import ChartSource, MarketState
from agents.data.posts import PostFinder
from agents.data.types import SourceError
from agents.llm import LLM
from agents.repo import BotRow, CallRow, Repo

log = logging.getLogger(__name__)

EQUITY_SNAPSHOT_SECONDS = 900
VOICE_ATTEMPTS = 4  # a sentence that breaks a wording rule is asked for again
NUMBER = re.compile(r"\d+(?:\.\d+)?")

# Called after a call is stored (announced or not) and after a call closes.
Hook = Callable[[BotRow, CallRow], Awaitable[None]]


def numbers_ok(text: str, allowed: str) -> bool:
    """True when every number in the text also appears in the facts it was written from."""
    known = {float(n) for n in NUMBER.findall(allowed.replace(",", ""))}
    return all(float(n) in known for n in NUMBER.findall(text.replace(",", "")))


class Engine:
    def __init__(
        self,
        settings: Settings,
        repo: Repo,
        market: MarketState,
        charts: ChartSource,
        posts: PostFinder,
        llm: LLM,
        clock: Callable[[], float] = time.time,
    ) -> None:
        self.settings = settings
        self.repo = repo
        self.market = market
        self.charts = charts
        self.posts = posts
        self.llm = llm
        self._clock = clock
        self._wake = asyncio.Event()
        # A price older than this is not traded on: the source is down or backing off.
        self._stale_after = max(120.0, 5 * settings.price_poll_seconds)
        self.lock = asyncio.Lock()  # held for a whole round of the bot loop
        self.on_call: list[Hook] = []
        self.on_close: list[Hook] = []

    # ------------------------------------------------------------ numbers

    def bankroll(self, bot: BotRow) -> float:
        if bot.limits:
            return float(bot.limits["bankroll_usd"])
        return self.settings.house_bankroll_usd

    def price(self, call: CallRow) -> float | None:
        ticker = self.market.ticker(call.venue, call.market, call.asset)
        return ticker.price if ticker else None

    def fresh_price(self, venue: str, market: str, asset: str, now: int) -> float | None:
        ticker = self.market.ticker(venue, market, asset)
        if ticker is None or now - ticker.ts > self._stale_after:
            return None
        return ticker.price

    def unrealized(self, bot: str) -> float:
        total = 0.0
        for call in self.repo.open_calls(bot):
            price = self.price(call)
            if price is not None:
                total += accounting.pnl_usd(call, price)
        return total

    def equity(self, bot: BotRow) -> float:
        return (
            self.bankroll(bot)
            + self.repo.realized(bot.label)
            + self.repo.bets_realized(bot.label)  # side bets on other bots' calls
            + self.unrealized(bot.label)
        )

    # ------------------------------------------------------------ loop

    async def on_market(self, _: MarketState) -> None:
        """Subscriber of the market watcher: wake the loop, never block the watcher."""
        self._wake.set()

    async def run(self) -> None:
        while True:
            await self._wake.wait()
            self._wake.clear()
            await self.step()

    async def step(self) -> None:
        async with self.lock:
            now = int(self._clock())
            for bot in self.repo.bots():
                try:
                    await self.step_bot(bot, now)
                except Exception:
                    log.exception("bot %s failed this round", bot.label)

    async def close_all(self, bot: BotRow, now: int) -> None:
        """Close every open call of a bot at the last known price (the bot is retiring)."""
        persona = persona_for(bot.persona, bot.params)
        for call in self.repo.open_calls(bot.label):
            await self._close(bot, persona, call, "closed", self.price(call) or call.entry, now)

    async def step_bot(self, bot: BotRow, now: int) -> None:
        persona = persona_for(bot.persona, bot.params)
        for call in self.repo.open_calls(bot.label):
            price = self.fresh_price(call.venue, call.market, call.asset, now)
            if price is None:
                continue
            status = accounting.exit_status(call, price, now, persona.p["max_hold_hours"])
            if status:
                await self._close(bot, persona, call, status, price, now)

        if now - self.repo.last_equity_ts(bot.label) >= EQUITY_SNAPSHOT_SECONDS:
            self.repo.add_equity(bot.label, now, round(self.equity(bot), 4))

        idea = self._look(bot, persona, now)
        if idea is not None:
            await self._open(bot, persona, idea, now)

    def _look(self, bot: BotRow, persona: Persona, now: int) -> Idea | None:
        open_calls = self.repo.open_calls(bot.label)
        if len(open_calls) >= persona.p["max_open"]:
            return None
        last = self.repo.last_call(bot.label)
        if last and now - last.created_at < persona.p["cooldown_minutes"] * 60:
            return None
        listed = set(self.market.assets(bot.venue, "perp")) | set(
            self.market.assets(bot.venue, "spot")
        )
        assets = [
            asset
            for asset in self.settings.watch_asset_list
            if asset in listed and self.market.reference(asset) is not None
        ]
        chosen = persona.p.get("assets")
        if chosen:  # the owner limited the bot to these at adoption
            assets = [asset for asset in assets if asset in chosen]
        if not assets:
            return None
        view = BotView(
            label=bot.label,
            venue=bot.venue,
            state=dict(bot.state),
            market=self.market,
            assets=assets,
            open_calls=open_calls,
            bankroll=self.bankroll(bot),
            equity=self.equity(bot),
            now=now,
        )
        idea = persona.look(view)
        if idea is None:
            return None
        max_bet = float(bot.limits["max_bet_usd"]) if bot.limits else None
        if max_bet is not None and idea.bet_usd > max_bet:
            idea = replace(idea, bet_usd=max_bet)
        return idea

    # ------------------------------------------------------------ calls

    async def _open(self, bot: BotRow, persona: Persona, idea: Idea, now: int) -> CallRow | None:
        ticker = self.market.ticker(bot.venue, idea.market, idea.asset)
        if ticker is None or now - ticker.ts > self._stale_after:
            return None
        entry = accounting.round_price(ticker.price)
        target, stop = accounting.levels(entry, idea.side, idea.target_pct, idea.stop_pct)
        try:
            bars = await self.charts.hourly(bot.venue, idea.market, idea.asset)
        except SourceError as exc:
            log.warning("%s: no chart for %s, idea postponed: %s", bot.label, idea.asset, exc)
            return None

        hour_ago = now - 3600
        announced = (
            self.repo.announced_since(bot.label, hour_ago) < self.settings.max_ideas_per_bot_hour
        )
        # A different wording each time, for the fixed line and for the model's prompt.
        turn = voices.turn(bot.label, self.repo.calls_made(bot.label, 0))
        sentence = persona.scripted_call(idea, entry, turn)
        summary = idea.research[0]
        source = None
        if announced:
            try:
                post = await self.posts.find(idea.asset)
            except Exception:
                log.exception("post search failed for %s", idea.asset)
                post = None
            if post is not None:
                source = {
                    "kind": post.kind,
                    "title": post.title,
                    "url": post.url,
                    "source": post.source,
                    "published_at": post.published_at.isoformat(),
                }
            earlier = self.repo.recent_sentences(bot.label)
            for attempt in range(VOICE_ATTEMPTS):
                messages = voices.call_messages(persona, idea, entry, turn + attempt, earlier)
                raw = await self.llm.say(bot.label, "call", messages)
                if raw is None:
                    break  # the LLM is off, over budget or failing: do not ask again
                said = voices.clean(raw)
                if said is None:
                    log.info("%s: the LLM promised profit or said nothing; line dropped", bot.label)
                elif not numbers_ok(said, messages[1]["content"]):
                    log.info("%s: the LLM used numbers it was not given; line dropped", bot.label)
                elif problem := voices.usable(said):
                    log.info("%s: the LLM %s; line dropped", bot.label, problem)
                elif not voices.one_sided(said, idea.side):
                    log.info("%s: the LLM pitched both sides; line dropped", bot.label)
                else:
                    sentence = said
                    break
            messages = voices.summary_messages(idea)
            summed = voices.clean(
                await self.llm.say(bot.label, "receipt", messages, max_tokens=80, temperature=0.2)
            )
            if summed and numbers_ok(summed, messages[1]["content"]):
                summary = summed

        call = self.repo.add_call(
            CallRow(
                id="",
                bot=bot.label,
                created_at=now,
                status="open",
                venue=bot.venue,
                market=idea.market,
                asset=idea.asset,
                instrument=ticker.instrument,
                side=idea.side,
                leverage=float(idea.leverage),
                entry=entry,
                target=target,
                stop=stop,
                bet_usd=idea.bet_usd,
                sentence=sentence,
                receipts={
                    "chart": {
                        "interval": "1h",
                        "candles": [
                            {"t": b.t, "o": b.o, "h": b.h, "l": b.l, "c": b.c, "v": b.v}
                            for b in bars
                        ],
                    },
                    "source": source,
                    "research": idea.research[:3],
                    "summary": summary,
                },
                announced=announced,
            )
        )
        if announced:
            self.repo.add_message(now, "pitch", sentence, author_label=bot.label, call_id=call.id)
        state = {**bot.state, **idea.state_update}
        self.repo.update_bot(bot.label, state=state, updated_at=now)
        bot.state = state
        log.info(
            "call %s by %s: %s %s %s at %g, bet %g USD%s",
            call.id, bot.label, call.side, call.asset, call.market, entry, call.bet_usd,
            "" if announced else " (over the hourly cap: stored, not announced)",
        )  # fmt: skip
        await self._run_hooks(self.on_call, bot, call)
        return call

    async def _close(
        self, bot: BotRow, persona: Persona, call: CallRow, status: str, price: float, now: int
    ) -> None:
        pnl = round(accounting.pnl_usd(call, price), 4)
        returned = round(accounting.return_pct(call, price), 2)
        self.repo.close_call(call.id, status, accounting.round_price(price), pnl, returned, now)
        state: dict[str, Any] = dict(bot.state)
        persona.after_close(state, pnl > 0)
        self.repo.update_bot(bot.label, state=state, updated_at=now)
        bot.state = state
        self.repo.add_equity(bot.label, now, round(self.equity(bot), 4))
        log.info("call %s by %s %s at %g: %+.2f USD", call.id, bot.label, status, price, pnl)
        closed = self.repo.call(call.id)
        await self._run_hooks(self.on_close, bot, closed or call)

    async def _run_hooks(self, hooks: list[Hook], bot: BotRow, call: CallRow) -> None:
        for hook in hooks:
            try:
                await hook(bot, call)
            except Exception:
                log.exception("hook failed for call %s", call.id)
