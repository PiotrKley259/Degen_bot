"""Smoke tests against the real public APIs. Skipped unless RUN_LIVE=1:

RUN_LIVE=1 uv run --project agents pytest agents/tests/test_live_sources.py -v
"""

import os

import pytest

from agents.config import Settings
from agents.data.binance import BinanceMarketData
from agents.data.derive import DeriveMarketData
from agents.data.http import new_client
from agents.data.market import ChartSource, MarketState, MarketWatcher
from agents.data.posts import NewsFeeds
from agents.db import Store

pytestmark = [
    pytest.mark.anyio,
    pytest.mark.skipif(os.environ.get("RUN_LIVE") != "1", reason="set RUN_LIVE=1 to hit real APIs"),
]

SETTINGS = Settings(_env_file=None)
ASSETS = SETTINGS.watch_asset_list


async def test_one_real_round_of_the_watcher():
    async with new_client() as client:
        binance = BinanceMarketData(
            client, SETTINGS.binance_spot_base_url, SETTINGS.binance_futures_base_url
        )
        derive = DeriveMarketData(client, SETTINGS.derive_api_url)
        store = Store(":memory:")
        watcher = MarketWatcher(store, MarketState(), binance, derive, ASSETS, 30)
        done = await watcher.run_due()
        assert done == ["binance-perp", "binance-spot", "derive-perp", "daily-bars", "prune"], (
            watcher.status()
        )
        state = watcher.state
        for asset in ASSETS:
            reference = state.reference(asset)
            assert reference is not None and reference.price > 0, asset
            assert state.ticker("derive", "perp", asset) is not None, asset
            assert state.high(asset) >= reference.price * 0.5
            assert len(state.daily(asset)) == 31
        bars = await ChartSource(store, binance, derive).hourly("derive", "perp", "ETH")
        assert len(bars) >= 24
        binance_price = state.ticker("binance", "perp", "BTC").price
        derive_price = state.ticker("derive", "perp", "BTC").price
        assert abs(binance_price / derive_price - 1) < 0.05


async def test_real_news_feeds():
    async with new_client() as client:
        headlines = await NewsFeeds(client, SETTINGS.news_feed_list).headlines()
        assert len(headlines) > 10
        assert all(post.url.startswith("http") and post.title for post in headlines)
