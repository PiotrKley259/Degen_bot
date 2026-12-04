"""Everything that runs around the clock in live mode, started with the server."""

import asyncio
import contextlib
import logging

import httpx2 as httpx

from agents.config import Settings
from agents.data.binance import BinanceMarketData
from agents.data.derive import DeriveMarketData
from agents.data.http import new_client
from agents.data.market import ChartSource, MarketState, MarketWatcher
from agents.data.posts import CryptoPanic, NewsFeeds, PostFinder, Reddit
from agents.db import Store

log = logging.getLogger(__name__)


class Runtime:
    """Owns the shared HTTP client, the database and the background tasks."""

    def __init__(self, settings: Settings, client: httpx.AsyncClient | None = None) -> None:
        self.settings = settings
        self.client = client or new_client()
        self.store = Store(settings.database_file)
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
        self._tasks: list[asyncio.Task] = []

    def _spawn(self, name: str, coroutine) -> None:
        task = asyncio.create_task(coroutine, name=name)
        task.add_done_callback(self._report)
        self._tasks.append(task)

    @staticmethod
    def _report(task: asyncio.Task) -> None:
        if not task.cancelled() and task.exception() is not None:
            log.error("background task %s died", task.get_name(), exc_info=task.exception())

    async def start(self) -> None:
        self._spawn("market-watcher", self.watcher.run())

    async def stop(self) -> None:
        for task in self._tasks:
            task.cancel()
        for task in self._tasks:
            with contextlib.suppress(asyncio.CancelledError, Exception):
                await task
        self._tasks.clear()
        await self.client.aclose()
        self.store.close()

    def health(self) -> dict:
        tasks = {task.get_name(): not task.done() for task in self._tasks}
        return {"tasks": tasks, "sources": self.watcher.status()}
