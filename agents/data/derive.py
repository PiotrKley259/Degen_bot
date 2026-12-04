"""Derive public market data (no key): perpetuals on the testnet.

Endpoints (docs.derive.xyz/openapi.json): POST public/get_tickers and
POST public/get_tradingview_chart_data. Tickers use short keys: M mark price,
I index price, stats.p 24h change as a fraction, stats.v 24h volume in USD,
stats.n number of trades.

Many testnet perpetuals never trade, so their 24h statistics are zero. Those
fields are then reported as None and the watcher falls back to the reference
market for signals.
"""

import time

import httpx2 as httpx

from agents.data.http import post_json
from agents.data.types import Bar, SourceError, Ticker

SUFFIX = "-PERP"


def instrument(asset: str) -> str:
    return f"{asset}{SUFFIX}"


class DeriveMarketData:
    def __init__(self, client: httpx.AsyncClient, api_url: str) -> None:
        self._client = client
        self._url = api_url

    async def _call(self, method: str, params: dict) -> object:
        body = await post_json(self._client, f"{self._url}/{method}", params)
        if not isinstance(body, dict) or "result" not in body:
            error = body.get("error") if isinstance(body, dict) else body
            raise SourceError(f"derive {method}: {error}")
        return body["result"]

    async def perp_tickers(self, assets: list[str]) -> list[Ticker]:
        """One request for every perpetual; only the watched assets are kept."""
        result = await self._call("public/get_tickers", {"instrument_type": "perp"})
        tickers = result.get("tickers") if isinstance(result, dict) else None
        if not isinstance(tickers, dict):
            raise SourceError("derive get_tickers: unexpected payload")
        wanted = {instrument(asset) for asset in assets}
        now = int(time.time())
        out = []
        try:
            for name, row in tickers.items():
                if name not in wanted:
                    continue
                mark = float(row["M"])
                if mark <= 0:
                    continue
                stats = row.get("stats") or {}
                traded = int(stats.get("n") or 0) > 0
                out.append(
                    Ticker(
                        venue="derive",
                        market="perp",
                        asset=name.removesuffix(SUFFIX),
                        instrument=name,
                        price=mark,
                        change_24h_pct=float(stats["p"]) * 100 if traded else None,
                        volume_24h_usd=float(stats["v"]) if traded else None,
                        high_24h=float(stats["h"]) if traded else None,
                        low_24h=float(stats["l"]) if traded else None,
                        ts=now,
                    )
                )
        except (KeyError, TypeError, ValueError) as exc:
            raise SourceError(f"derive tickers: {exc!r}") from exc
        return out

    async def bars(self, asset: str, period_seconds: int, count: int) -> list[Bar]:
        """Candles, oldest first. Empty or short when the instrument rarely trades."""
        end = int(time.time())
        result = await self._call(
            "public/get_tradingview_chart_data",
            {
                "instrument_name": instrument(asset),
                "start_timestamp": end - period_seconds * count,
                "end_timestamp": end,
                "period": period_seconds,
            },
        )
        if not isinstance(result, list):
            raise SourceError("derive chart data: unexpected payload")
        try:
            bars = [
                Bar(
                    t=int(row["timestamp_bucket"]),
                    o=float(row["open_price"]),
                    h=float(row["high_price"]),
                    l=float(row["low_price"]),
                    c=float(row["close_price"]),
                    v=float(row["volume_usd"]),
                )
                for row in result
            ]
        except (KeyError, TypeError, ValueError) as exc:
            raise SourceError(f"derive bars {asset}: {exc!r}") from exc
        return sorted(bars, key=lambda bar: bar.t)
