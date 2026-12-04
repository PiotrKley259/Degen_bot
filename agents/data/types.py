from dataclasses import dataclass
from datetime import datetime


@dataclass(frozen=True, slots=True)
class Ticker:
    """One price snapshot of one instrument."""

    venue: str  # derive | binance
    market: str  # perp | spot
    asset: str  # BTC, ETH, ...
    instrument: str  # name on the venue
    price: float  # mark price for perps, last price for spot
    change_24h_pct: float | None
    volume_24h_usd: float | None
    high_24h: float | None
    low_24h: float | None
    ts: int  # Unix seconds


@dataclass(frozen=True, slots=True)
class Bar:
    t: int  # open time, Unix seconds
    o: float
    h: float
    l: float  # noqa: E741
    c: float
    v: float  # volume in USD


@dataclass(frozen=True, slots=True)
class Post:
    """A Reddit post or a news headline that can back a call."""

    kind: str  # reddit | news
    title: str
    url: str
    source: str
    published_at: datetime


class SourceError(Exception):
    """A data source failed. retry_after is the pause the source asked for, if any."""

    def __init__(self, message: str, retry_after: float | None = None) -> None:
        super().__init__(message)
        self.retry_after = retry_after
