"""Market collectors and the watcher loop, against recorded response shapes."""

import json

import httpx2 as httpx
import pytest

from agents.config import Settings
from agents.data.binance import BinanceMarketData
from agents.data.derive import DeriveMarketData
from agents.data.market import ChartSource, MarketState, MarketWatcher
from agents.data.types import Bar, SourceError, Ticker
from agents.db import Store

pytestmark = pytest.mark.anyio

SPOT = "https://demo-api.binance.com"
FUTURES = "https://demo-fapi.binance.com"
DERIVE = "https://testnet.api.derive.xyz/v3"


def binance_row(symbol, last, change, volume="1000000.0"):
    return {
        "symbol": symbol,
        "lastPrice": last,
        "priceChangePercent": change,
        "quoteVolume": volume,
        "highPrice": "1652.37",
        "lowPrice": "1535.99",
    }


KLINE = [1796396400000, "1567.20", "1567.40", "1550.84", "1559.59", "3937033.2",
         1796399999999, "6138976266.01", 16728, "2356053.5", "3674361021.2", "0"]  # fmt: skip
DERIVE_TICKERS = {
    "result": {
        "tickers": {
            "ETH-PERP": {
                "M": "1558.84",
                "I": "1559.2",
                "stats": {
                    "c": "915.5",
                    "v": "1451440.51",
                    "n": 8402,
                    "h": "1660.8",
                    "l": "1532.61",
                    "p": "-0.033",
                },
            },  # fmt: skip
            "ADA-PERP": {
                "M": "0.1365",
                "I": "0.1366",
                "stats": {"c": "0", "v": "0", "n": 0, "h": "0", "l": "0", "p": "0"},
            },  # fmt: skip
            "ZEC-PERP": {"M": "40.1", "I": "40.1", "stats": {"n": 0}},
        }
    }
}
DERIVE_BARS = {
    "result": [
        {
            "open_price": "1554.92",
            "high_price": "1565.17",
            "low_price": "1553.93",
            "close_price": "1558.52",
            "volume_usd": "27599.6",
            "timestamp_bucket": 1796400000,
        },
        {
            "open_price": "1564.15",
            "high_price": "1572.47",
            "low_price": "1549.29",
            "close_price": "1556.02",
            "volume_usd": "55130.3",
            "timestamp_bucket": 1796396400,
        },
    ]  # fmt: skip
}


class Api:
    """A fake of both venues. `fail` maps a URL fragment to a response to return instead."""

    def __init__(self):
        self.fail: dict[str, httpx.Response] = {}
        self.requests: list[httpx.Request] = []

    def __call__(self, request: httpx.Request) -> httpx.Response:
        self.requests.append(request)
        url = str(request.url)
        for fragment, response in self.fail.items():
            if fragment in url:
                return response
        if "/fapi/v1/ticker/24hr" in url:
            return httpx.Response(
                200,
                json=[
                    binance_row("ETHUSDT", "1561.00", "-3.532"),
                    binance_row("BTCUSDT", "43210.5", "1.25"),
                    binance_row("PEPEUSDT", "0.00001", "40.0"),
                ],
            )
        if "/api/v3/ticker/24hr" in url:
            return httpx.Response(200, json=[binance_row("ETHUSDT", "1560.03", "-3.783")])
        if "klines" in url:
            return httpx.Response(200, json=[KLINE, KLINE])
        if "get_tickers" in url:
            return httpx.Response(200, json=DERIVE_TICKERS)
        if "get_tradingview_chart_data" in url:
            return httpx.Response(200, json=DERIVE_BARS)
        return httpx.Response(404)


@pytest.fixture
def api():
    return Api()


@pytest.fixture
async def client(api):
    async with httpx.AsyncClient(transport=httpx.MockTransport(api)) as client:
        yield client


@pytest.fixture
def binance(client):
    return BinanceMarketData(client, SPOT, FUTURES)


@pytest.fixture
def derive(client):
    return DeriveMarketData(client, DERIVE)


# ---------------------------------------------------------------- collectors


async def test_binance_futures_tickers_keep_only_watched_assets(binance):
    tickers = await binance.futures_tickers(["ETH", "BTC"])
    assert [(t.asset, t.instrument, t.market) for t in tickers] == [
        ("ETH", "ETHUSDT", "perp"),
        ("BTC", "BTCUSDT", "perp"),
    ]
    eth = tickers[0]
    assert (eth.venue, eth.price, eth.change_24h_pct) == ("binance", 1561.0, -3.532)
    assert eth.volume_24h_usd == 1_000_000.0 and eth.high_24h == 1652.37


async def test_binance_spot_tickers_ask_for_the_watched_symbols(binance, api):
    tickers = await binance.spot_tickers(["ETH", "BTC"])
    assert [(t.asset, t.market, t.price) for t in tickers] == [("ETH", "spot", 1560.03)]
    assert api.requests[-1].url.params["symbols"] == '["ETHUSDT","BTCUSDT"]'


async def test_binance_bars(binance, api):
    bars = await binance.bars("ETH", "1h", 2)
    assert bars[0] == Bar(t=1796396400, o=1567.2, h=1567.4, l=1550.84, c=1559.59, v=6138976266.01)
    params = api.requests[-1].url.params
    assert (params["symbol"], params["interval"], params["limit"]) == ("ETHUSDT", "1h", "2")
    await binance.bars("ETH", "1h", 2, market="spot")
    assert api.requests[-1].url.path == "/api/v3/klines"


async def test_derive_tickers_report_no_statistics_for_untraded_perps(derive, api):
    tickers = {t.asset: t for t in await derive.perp_tickers(["ETH", "ADA"])}
    assert set(tickers) == {"ETH", "ADA"}
    eth, ada = tickers["ETH"], tickers["ADA"]
    assert (eth.price, eth.instrument, eth.venue) == (1558.84, "ETH-PERP", "derive")
    assert eth.change_24h_pct == pytest.approx(-3.3) and eth.volume_24h_usd == 1451440.51
    assert ada.price == 0.1365
    assert ada.change_24h_pct is None and ada.volume_24h_usd is None and ada.high_24h is None
    assert json.loads(api.requests[-1].content) == {"instrument_type": "perp"}


async def test_derive_bars_are_sorted(derive):
    bars = await derive.bars("ETH", 3600, 2)
    assert [bar.t for bar in bars] == [1796396400, 1796400000]
    assert bars[1].c == 1558.52 and bars[1].v == 27599.6


async def test_failures_become_source_errors(binance, derive, api):
    api.fail["/fapi/v1/ticker/24hr"] = httpx.Response(500)
    with pytest.raises(SourceError):
        await binance.futures_tickers(["ETH"])

    api.fail["/fapi/v1/ticker/24hr"] = httpx.Response(429, headers={"Retry-After": "120"})
    with pytest.raises(SourceError) as caught:
        await binance.futures_tickers(["ETH"])
    assert caught.value.retry_after == 120

    api.fail["/fapi/v1/ticker/24hr"] = httpx.Response(200, json={"code": -1, "msg": "nope"})
    with pytest.raises(SourceError):
        await binance.futures_tickers(["ETH"])

    api.fail["get_tickers"] = httpx.Response(200, json={"error": {"code": 1, "message": "x"}})
    with pytest.raises(SourceError):
        await derive.perp_tickers(["ETH"])

    def unreachable(request):
        raise httpx.ConnectError("no route")

    async with httpx.AsyncClient(transport=httpx.MockTransport(unreachable)) as offline:
        with pytest.raises(SourceError):
            await DeriveMarketData(offline, DERIVE).perp_tickers(["ETH"])


# ---------------------------------------------------------------- state


def ticker(venue, market, asset, price, change=None, volume=None):
    return Ticker(venue, market, asset, asset, price, change, volume, None, None, 1796400000)


def test_reference_prefers_the_liquid_market():
    state = MarketState()
    state.put([ticker("derive", "perp", "ETH", 1558.0), ticker("derive", "perp", "ZEC", 40.0, 2.0)])
    assert state.reference("ETH") is None  # no market with statistics yet
    assert state.reference("ZEC").venue == "derive"
    state.put([ticker("binance", "spot", "ETH", 1560.0, -3.7, 9e8)])
    assert state.reference("ETH").market == "spot"
    state.put([ticker("binance", "perp", "ETH", 1561.0, -3.5, 1e9)])
    assert state.reference("ETH").market == "perp"
    assert state.ticker("derive", "perp", "ETH").price == 1558.0
    assert state.assets("derive", "perp") == ["ETH", "ZEC"]


def test_high_and_volume_ratio_ignore_the_unfinished_day():
    state = MarketState()
    days = [Bar(t=i * 86400, o=1, h=100 + i, l=1, c=1, v=200.0) for i in range(10)]
    days[-1] = Bar(t=9 * 86400, o=1, h=999, l=1, c=1, v=5.0)  # today, still forming
    state.set_daily("ETH", days)
    assert state.high("ETH", days=30) == 108
    assert state.high("ETH", days=3) == 108
    assert state.high("BTC") is None
    state.put([ticker("binance", "perp", "ETH", 1561.0, -3.5, 500.0)])
    assert state.volume_ratio("ETH") == 2.5
    assert state.volume_ratio("BTC") is None


# ---------------------------------------------------------------- watcher


class Clock:
    def __init__(self):
        self.now = 1000.0

    def __call__(self):
        return self.now


@pytest.fixture
def store():
    store = Store(":memory:")
    yield store
    store.close()


@pytest.fixture
def clock():
    return Clock()


@pytest.fixture
def watcher(store, binance, derive, clock):
    return MarketWatcher(store, MarketState(), binance, derive, ["ETH", "BTC"], 30, clock)


async def test_one_round_fills_state_and_database(watcher, store):
    seen = []

    async def subscriber(state):
        seen.append(state.reference("ETH").price)

    watcher.subscribe(subscriber)
    done = await watcher.run_due()
    assert done == ["binance-perp", "binance-spot", "derive-perp", "daily-bars", "prune"]
    assert seen == [1561.0]
    assert watcher.state.ticker("derive", "perp", "ETH").price == 1558.84
    assert len(watcher.state.daily("ETH")) == 2
    rows = store.query("SELECT venue, market, asset FROM ticks ORDER BY venue, market, asset")
    assert [tuple(row) for row in rows] == [
        ("binance", "perp", "BTC"),
        ("binance", "perp", "ETH"),
        ("binance", "spot", "ETH"),
        ("derive", "perp", "ETH"),
    ]
    assert store.one("SELECT COUNT(*) FROM bars WHERE interval = '1d'")[0] == 2
    assert all(source["ok"] for source in watcher.status().values())


async def test_nothing_runs_before_the_interval(watcher, clock, api):
    await watcher.run_due()
    calls = len(api.requests)
    clock.now += 29
    assert await watcher.run_due() == []
    assert len(api.requests) == calls
    clock.now += 1
    assert await watcher.run_due() == ["binance-perp", "binance-spot", "derive-perp"]


async def test_a_failing_source_backs_off_and_the_rest_keep_running(watcher, clock, api):
    api.fail["get_tickers"] = httpx.Response(503)
    assert "derive-perp" not in await watcher.run_due()
    status = watcher.status()["derive-perp"]
    assert (status["ok"], status["failures"]) == (False, 1)
    assert "503" in status["last_error"]
    assert watcher.state.reference("ETH").price == 1561.0  # Binance still delivered

    clock.now += 30  # derive waits 60s after the first failure
    assert await watcher.run_due() == ["binance-perp", "binance-spot"]
    clock.now += 30
    assert "derive-perp" not in await watcher.run_due()  # second failure: waits 120s
    assert watcher.status()["derive-perp"]["failures"] == 2

    del api.fail["get_tickers"]
    clock.now += 119
    assert "derive-perp" not in await watcher.run_due()
    clock.now += 1
    assert "derive-perp" in await watcher.run_due()
    assert watcher.status()["derive-perp"] == {
        "ok": True, "failures": 0, "last_error": None,
        "last_ok": watcher.status()["derive-perp"]["last_ok"],
    }  # fmt: skip


async def test_rate_limit_pause_is_respected_and_capped_backoff(watcher, clock, api):
    api.fail["/fapi/v1/ticker/24hr"] = httpx.Response(429, headers={"Retry-After": "900"})
    await watcher.run_due()
    clock.now += 899
    assert "binance-perp" not in await watcher.run_due()
    assert watcher.status()["binance-perp"]["failures"] == 1  # it did not even try

    api.fail["/fapi/v1/ticker/24hr"] = httpx.Response(500)
    for _ in range(8):
        clock.now += 901
        await watcher.run_due()
    before = len(api.requests)
    clock.now += 300  # the backoff never exceeds five minutes
    await watcher.run_due()
    assert any("/fapi/v1/ticker/24hr" in str(r.url) for r in api.requests[before:])


async def test_a_broken_subscriber_does_not_stop_the_loop(watcher, clock):
    async def broken(state):
        raise RuntimeError("bot bug")

    watcher.subscribe(broken)
    assert await watcher.run_due()
    clock.now += 30
    assert await watcher.run_due()


async def test_old_ticks_are_pruned(watcher, store):
    store.execute("INSERT INTO ticks VALUES ('binance', 'perp', 'ETH', 1000, 1.0, NULL, NULL)")
    await watcher.run_due()
    assert store.one("SELECT COUNT(*) FROM ticks WHERE ts = 1000")[0] == 0
    assert store.one("SELECT COUNT(*) FROM ticks")[0] == 4


async def test_chart_falls_back_to_the_reference_market(store, binance, derive, api):
    charts = ChartSource(store, binance, derive)
    bars = await charts.hourly("derive", "perp", "ETH")  # derive returns 2 of 48 bars
    assert bars[0].t == 1796396400 and bars[0].v == 6138976266.01  # the Binance candles
    assert store.one("SELECT venue FROM bars WHERE interval = '1h' LIMIT 1")[0] == "binance"

    api.fail["get_tradingview_chart_data"] = httpx.Response(500)
    assert len(await charts.hourly("derive", "perp", "ETH")) == 2
    assert len(await charts.hourly("binance", "spot", "ETH")) == 2
    assert api.requests[-1].url.path == "/api/v3/klines"


# ---------------------------------------------------------------- settings


def test_only_testnet_hosts_are_accepted():
    Settings(_env_file=None, binance_spot_base_url="https://testnet.binance.vision/")
    for field, url in [
        ("binance_spot_base_url", "https://api.binance.com"),
        ("binance_futures_base_url", "https://fapi.binance.com"),
        ("derive_api_url", "https://api.derive.xyz/v3"),
    ]:
        with pytest.raises(ValueError, match="testnet"):
            Settings(_env_file=None, **{field: url})
