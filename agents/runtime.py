"""Everything that runs around the clock in live mode, started with the server."""

import asyncio
import contextlib
import logging
from dataclasses import dataclass

import httpx2 as httpx

from agents.config import Settings
from agents.data.binance import BinanceMarketData
from agents.data.derive import DeriveMarketData
from agents.data.http import new_client
from agents.data.market import ChartSource, MarketState, MarketWatcher
from agents.data.posts import CryptoPanic, NewsFeeds, PostFinder, Reddit
from agents.db import Store
from agents.den import Den
from agents.engine import Engine
from agents.ens.client import Ens, FakeEns, HttpEns
from agents.fleet import Fleet
from agents.llm import LLM
from agents.repo import Repo
from agents.trading import Trader

log = logging.getLogger(__name__)


@dataclass(frozen=True)
class Standing:
    """A bot's place in the ranking. Empty until the scoring job has run."""

    score: float | None = None
    rank: int | None = None
    is_king: bool = False


class Runtime:
    """Owns the shared HTTP client, the database and the background tasks."""

    def __init__(
        self,
        settings: Settings,
        client: httpx.AsyncClient | None = None,
        ens: Ens | None = None,
    ) -> None:
        self.settings = settings
        self.client = client or new_client()
        self.store = Store(settings.database_file)
        self.repo = Repo(self.store)
        self.market = MarketState()
        binance = BinanceMarketData(
            self.client, settings.binance_spot_base_url, settings.binance_futures_base_url
        )
        derive = DeriveMarketData(self.client, settings.derive_api_url)
        self.watcher = MarketWatcher(
            self.store,
            self.market,
            binance,
            derive,
            settings.watch_asset_list,
            settings.price_poll_seconds,
        )
        self.charts = ChartSource(self.store, binance, derive)
        self.posts = PostFinder(
            Reddit(self.client, settings.reddit_client_id, settings.reddit_client_secret),
            CryptoPanic(self.client, settings.cryptopanic_token),
            NewsFeeds(self.client, settings.news_feed_list),
        )
        self.llm = LLM(settings, self.repo, http=self.client)
        self.engine = Engine(settings, self.repo, self.market, self.charts, self.posts, self.llm)
        self.trader = Trader(settings, self.repo, self.client)
        if ens is None:
            mnemonic = settings.bot_mnemonic.get_secret_value()
            ens = (
                FakeEns(settings.ens_project_name, mnemonic)
                if settings.ens_mock
                else HttpEns(
                    self.client,
                    settings.ens_service_url,
                    settings.ens_service_token.get_secret_value(),
                )
            )
        self.ens = ens
        self.fleet = Fleet(settings, self.repo, ens, self.engine.equity, self.engine.bankroll)
        self.den = Den(settings, self.repo, self.engine, self.fleet, self.llm, self.client)
        self.engine.on_call += [self.trader.on_call, self.fleet.on_call, self.den.on_call]
        self.engine.on_close += [self.trader.on_close, self.fleet.on_close]
        self.watcher.subscribe(self.engine.on_market)
        self._tasks: list[asyncio.Task] = []

    def standing(self, label: str) -> Standing:
        return Standing()

    def _spawn(self, name: str, coroutine) -> None:
        task = asyncio.create_task(coroutine, name=name)
        task.add_done_callback(self._report)
        self._tasks.append(task)

    @staticmethod
    def _report(task: asyncio.Task) -> None:
        if not task.cancelled() and task.exception() is not None:
            log.error("background task %s died", task.get_name(), exc_info=task.exception())

    async def start(self) -> None:
        if self.settings.ens_mock:
            log.warning("ENS_MOCK=1: the fleet lives in memory, nothing is written to ENS")
        if not self.llm.enabled:
            log.warning("HF_TOKEN is not set: bots speak in scripted lines only")
        self._spawn("market-watcher", self.watcher.run())
        self._spawn("bots", self.engine.run())
        self._spawn("fleet", self.fleet.run())

    async def stop(self) -> None:
        for task in self._tasks:
            task.cancel()
        for task in self._tasks:
            with contextlib.suppress(asyncio.CancelledError, Exception):
                await task
        self._tasks.clear()
        await self.den.stop()
        await self.trader.close()
        await self.client.aclose()
        self.store.close()

    def health(self) -> dict:
        tasks = {task.get_name(): not task.done() for task in self._tasks}
        return {"tasks": tasks, "sources": self.watcher.status(), "ens": self.fleet.status()}
