"""The 24/7 market watcher.

One loop polls both venues on a fixed interval and keeps the latest prices in
memory (MarketState) and a history in SQLite. Every bot reads the same state,
so adding a bot adds no API calls. Each source backs off on its own when it
fails; the loop itself never stops.
"""

import asyncio
import logging
import time
from collections.abc import Awaitable, Callable
from dataclasses import dataclass

from agents.data.binance import BinanceMarketData
from agents.data.derive import DeriveMarketData
from agents.data.types import Bar, SourceError, Ticker
from agents.db import Store

log = logging.getLogger(__name__)

MAX_BACKOFF_SECONDS = 300.0
DAILY_BARS = 31
DAILY_REFRESH_SECONDS = 3600.0
TICK_RETENTION_SECONDS = 2 * 86400
HOURLY_RETENTION_SECONDS = 10 * 86400
CHART_BARS = 48


class MarketState:
    """Latest prices and daily bars. Read by every bot, written by the watcher."""

    def __init__(self) -> None:
        self._latest: dict[tuple[str, str, str], Ticker] = {}
        self._daily: dict[str, list[Bar]] = {}

    def put(self, tickers: list[Ticker]) -> None:
        for ticker in tickers:
            self._latest[(ticker.venue, ticker.market, ticker.asset)] = ticker

    def ticker(self, venue: str, market: str, asset: str) -> Ticker | None:
        return self._latest.get((venue, market, asset))

    def assets(self, venue: str, market: str) -> list[str]:
        return sorted(a for (v, m, a) in self._latest if v == venue and m == market)

    def reference(self, asset: str) -> Ticker | None:
        """The ticker used for signals: the most liquid market that quotes the asset.

        Derive testnet perpetuals often have no trades, so their 24h change and
        volume are empty; Binance futures is the reference when it lists the asset.
        """
        for key in (("binance", "perp"), ("binance", "spot"), ("derive", "perp")):
            ticker = self._latest.get((*key, asset))
            if ticker is not None and ticker.change_24h_pct is not None:
                return ticker
        return None

    def set_daily(self, asset: str, bars: list[Bar]) -> None:
        self._daily[asset] = bars

    def daily(self, asset: str) -> list[Bar]:
        """Daily bars of the reference market, oldest first; the last one is today."""
        return self._daily.get(asset, [])

    def high(self, asset: str, days: int = 30) -> float | None:
        """Highest price over the last `days` completed days."""
        completed = self.daily(asset)[:-1][-days:]
        return max((bar.h for bar in completed), default=None)

    def volume_ratio(self, asset: str, days: int = 7) -> float | None:
        """24h volume divided by the average daily volume of the previous days."""
        ticker = self.reference(asset)
        completed = self.daily(asset)[:-1][-days:]
        if ticker is None or not ticker.volume_24h_usd or not completed:
            return None
        average = sum(bar.v for bar in completed) / len(completed)
        return ticker.volume_24h_usd / average if average > 0 else None

    def age_seconds(self, venue: str) -> float | None:
        stamps = [t.ts for (v, _, _), t in self._latest.items() if v == venue]
        return time.time() - max(stamps) if stamps else None


@dataclass
class _Job:
    name: str
    interval: float
    run: Callable[[], Awaitable[None]]
    notifies: bool = False
    next_due: float = 0.0
    failures: int = 0
    last_error: str | None = None
    last_ok: float | None = None


class MarketWatcher:
    def __init__(
        self,
        store: Store,
        state: MarketState,
        binance: BinanceMarketData,
        derive: DeriveMarketData,
        assets: list[str],
        poll_seconds: float,
        clock: Callable[[], float] = time.monotonic,
    ) -> None:
        self._store = store
        self.state = state
        self._binance = binance
        self._derive = derive
        self._assets = assets
        self._clock = clock
        self._subscribers: list[Callable[[MarketState], Awaitable[None]]] = []
        self._jobs = [
            _Job("binance-perp", poll_seconds, self._binance_perp, notifies=True),
            _Job("binance-spot", poll_seconds, self._binance_spot, notifies=True),
            _Job("derive-perp", poll_seconds, self._derive_perp, notifies=True),
            _Job("daily-bars", DAILY_REFRESH_SECONDS, self._daily_bars),
            _Job("prune", DAILY_REFRESH_SECONDS, self._prune),
        ]

    def subscribe(self, callback: Callable[[MarketState], Awaitable[None]]) -> None:
        """Call `callback` after every round that brought new prices."""
        self._subscribers.append(callback)

    # ------------------------------------------------------------ jobs

    def _save(self, tickers: list[Ticker]) -> None:
        self.state.put(tickers)
        self._store.executemany(
            "INSERT OR REPLACE INTO ticks VALUES (?, ?, ?, ?, ?, ?, ?)",
            [
                (t.venue, t.market, t.asset, t.ts, t.price, t.change_24h_pct, t.volume_24h_usd)
                for t in tickers
            ],
        )

    async def _binance_perp(self) -> None:
        self._save(await self._binance.futures_tickers(self._assets))

    async def _binance_spot(self) -> None:
        self._save(await self._binance.spot_tickers(self._assets))

    async def _derive_perp(self) -> None:
        self._save(await self._derive.perp_tickers(self._assets))

    async def _daily_bars(self) -> None:
        for asset in self._assets:
            bars = await self._binance.bars(asset, "1d", DAILY_BARS)
            self.state.set_daily(asset, bars)
            self._store.executemany(
                "INSERT OR REPLACE INTO bars VALUES ('binance', 'perp', ?, '1d', ?, ?, ?, ?, ?, ?)",
                [(asset, b.t, b.o, b.h, b.l, b.c, b.v) for b in bars],
            )
            await asyncio.sleep(0)

    async def _prune(self) -> None:
        now = int(time.time())
        self._store.execute("DELETE FROM ticks WHERE ts < ?", (now - TICK_RETENTION_SECONDS,))
        self._store.execute(
            "DELETE FROM bars WHERE interval = '1h' AND t < ?", (now - HOURLY_RETENTION_SECONDS,)
        )

    # ------------------------------------------------------------ loop

    async def run_due(self) -> list[str]:
        """Run every job that is due. Returns the names of the jobs that succeeded."""
        succeeded = []
        notify = False
        for job in self._jobs:
            now = self._clock()
            if now < job.next_due:
                continue
            try:
                await job.run()
            except Exception as exc:
                job.failures += 1
                job.last_error = f"{type(exc).__name__}: {exc}"
                delay = min(job.interval * 2**job.failures, MAX_BACKOFF_SECONDS)
                if isinstance(exc, SourceError) and exc.retry_after:
                    delay = max(delay, exc.retry_after)
                job.next_due = self._clock() + delay
                level = logging.WARNING if isinstance(exc, SourceError) else logging.ERROR
                log.log(level, "%s failed (%d in a row), retry in %.0fs: %s",
                        job.name, job.failures, delay, exc,
                        exc_info=not isinstance(exc, SourceError))  # fmt: skip
                continue
            if job.failures:
                log.info("%s recovered after %d failures", job.name, job.failures)
            job.failures = 0
            job.last_error = None
            job.last_ok = time.time()
            job.next_due = now + job.interval
            succeeded.append(job.name)
            notify = notify or job.notifies
        if notify:
            for callback in self._subscribers:
                try:
                    await callback(self.state)
                except Exception:
                    log.exception("market subscriber failed")
        return succeeded

    async def run(self) -> None:
        """Poll forever. Cancel the task to stop."""
        log.info("market watcher started for %s", ", ".join(self._assets))
        while True:
            await self.run_due()
            wait = min(job.next_due for job in self._jobs) - self._clock()
            await asyncio.sleep(max(0.2, min(wait, 5.0)))

    def status(self) -> dict[str, dict]:
        return {
            job.name: {
                "ok": job.failures == 0 and job.last_ok is not None,
                "failures": job.failures,
                "last_ok": job.last_ok,
                "last_error": job.last_error,
            }
            for job in self._jobs
        }


class ChartSource:
    """Hourly candles for a call's chart, from the venue of the call when it has them."""

    def __init__(self, store: Store, binance: BinanceMarketData, derive: DeriveMarketData) -> None:
        self._store = store
        self._binance = binance
        self._derive = derive

    async def hourly(self, venue: str, market: str, asset: str) -> list[Bar]:
        bars: list[Bar] = []
        if venue == "derive":
            try:
                bars = await self._derive.bars(asset, 3600, CHART_BARS)
            except SourceError as exc:
                log.warning("derive chart failed for %s: %s", asset, exc)
            if len(bars) < CHART_BARS // 2:
                # A thinly traded testnet perpetual has gaps; the reference market does not.
                venue, market, bars = "binance", "perp", []
        if not bars:
            bars = await self._binance.bars(asset, "1h", CHART_BARS, market)
        self._store.executemany(
            "INSERT OR REPLACE INTO bars VALUES (?, ?, ?, '1h', ?, ?, ?, ?, ?, ?)",
            [(venue, market, asset, b.t, b.o, b.h, b.l, b.c, b.v) for b in bars],
        )
        return bars
