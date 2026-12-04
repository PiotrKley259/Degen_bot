"""Build a market by hand for bot and engine tests."""

from agents.data.market import MarketState
from agents.data.types import Bar, Ticker

DAY = 86400


def put(state: MarketState, now: int, asset: str, price: float, change=0.0, volume=1e9) -> None:
    """One asset quoted on every venue and market at the same price."""
    state.put(
        [
            Ticker(
                "binance", "perp", asset, f"{asset}USDT", price, change, volume, None, None, now
            ),
            Ticker(
                "binance", "spot", asset, f"{asset}USDT", price, change, volume, None, None, now
            ),
            Ticker("derive", "perp", asset, f"{asset}-PERP", price, None, None, None, None, now),
        ]
    )


def history(state: MarketState, asset: str, high: float, volume: float = 5e8, days: int = 31):
    """Daily bars whose 30-day high is `high`; the last bar is the unfinished day."""
    bars = [Bar(t=i * DAY, o=high, h=high, l=high / 2, c=high, v=volume) for i in range(days)]
    state.set_daily(asset, bars)


def market(now: int, assets: dict[str, tuple[float, float, float]]) -> MarketState:
    """assets: name -> (price, 24h change in percent, 30-day high)."""
    state = MarketState()
    for asset, (price, change, high) in assets.items():
        put(state, now, asset, price, change)
        history(state, asset, high)
    return state
