"""Binance public market data (no key). Symbols are <ASSET>USDT.

Endpoints: GET /fapi/v1/ticker/24hr, /fapi/v1/klines (futures) and
GET /api/v3/ticker/24hr, /api/v3/klines (spot). The default base URLs are the
demo-trading hosts, which quote the live market.
"""

import json
import time

import httpx2 as httpx

from agents.data.http import get_json
from agents.data.types import Bar, SourceError, Ticker

QUOTE = "USDT"


def symbol(asset: str) -> str:
    return f"{asset}{QUOTE}"


def _ticker(row: dict, market: str, ts: int) -> Ticker:
    name = row["symbol"]
    return Ticker(
        venue="binance",
        market=market,
        asset=name.removesuffix(QUOTE),
        instrument=name,
        price=float(row["lastPrice"]),
        change_24h_pct=float(row["priceChangePercent"]),
        volume_24h_usd=float(row["quoteVolume"]),
        high_24h=float(row["highPrice"]),
        low_24h=float(row["lowPrice"]),
        ts=ts,
    )


class BinanceMarketData:
    def __init__(self, client: httpx.AsyncClient, spot_url: str, futures_url: str) -> None:
        self._client = client
        self._spot = spot_url
        self._futures = futures_url

    async def futures_tickers(self, assets: list[str]) -> list[Ticker]:
        """One request for every perpetual; only the watched assets are kept."""
        rows = await get_json(self._client, f"{self._futures}/fapi/v1/ticker/24hr")
        wanted = {symbol(asset) for asset in assets}
        return self._parse(rows, wanted, "perp")

    async def spot_tickers(self, assets: list[str]) -> list[Ticker]:
        symbols = json.dumps([symbol(asset) for asset in assets], separators=(",", ":"))
        rows = await get_json(
            self._client, f"{self._spot}/api/v3/ticker/24hr", params={"symbols": symbols}
        )
        return self._parse(rows, {symbol(asset) for asset in assets}, "spot")

    @staticmethod
    def _parse(rows: object, wanted: set[str], market: str) -> list[Ticker]:
        if not isinstance(rows, list):
            raise SourceError(f"binance {market} tickers: unexpected payload")
        now = int(time.time())
        try:
            return [
                _ticker(row, market, now)
                for row in rows
                if row.get("symbol") in wanted and float(row["lastPrice"]) > 0
            ]
        except (KeyError, TypeError, ValueError) as exc:
            raise SourceError(f"binance {market} tickers: {exc!r}") from exc

    async def bars(self, asset: str, interval: str, limit: int, market: str = "perp") -> list[Bar]:
        """Candles, oldest first. The last one is still forming."""
        base, path = (
            (self._futures, "/fapi/v1/klines")
            if market == "perp"
            else (self._spot, "/api/v3/klines")
        )
        rows = await get_json(
            self._client,
            base + path,
            params={"symbol": symbol(asset), "interval": interval, "limit": limit},
        )
        try:
            return [
                Bar(
                    t=int(row[0]) // 1000,
                    o=float(row[1]),
                    h=float(row[2]),
                    l=float(row[3]),
                    c=float(row[4]),
                    v=float(row[7]),
                )
                for row in rows
            ]
        except (IndexError, TypeError, ValueError) as exc:
            raise SourceError(f"binance bars {asset}: {exc!r}") from exc
