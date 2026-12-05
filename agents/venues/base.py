"""One interface for both venues. Testnets only (CLAUDE.md)."""

from abc import ABC, abstractmethod
from dataclasses import dataclass
from decimal import ROUND_DOWN, Decimal


class VenueError(Exception):
    """The venue refused or failed. The message is safe to show to the user."""


@dataclass(frozen=True)
class VenueOrder:
    venue: str
    venue_order_id: str
    instrument: str
    market: str  # perp | spot
    side: str  # long | short: the direction of the trade that was made
    size: float  # filled, in units of the asset
    price: float  # average fill price
    notional_usd: float
    leverage: float
    placed_at: int  # Unix seconds
    subaccount_id: int | None = None


@dataclass(frozen=True)
class VenuePosition:
    instrument: str
    market: str
    side: str
    size: float
    entry_price: float
    mark_price: float
    unrealized_pnl_usd: float


@dataclass(frozen=True)
class Access:
    """What the linked credentials may do, as far as the venue reports it."""

    can_trade: bool
    can_withdraw: bool | None  # None: the venue does not say
    detail: str


def floor_to_step(value: float | Decimal, step: str | Decimal) -> Decimal:
    """Round down to a multiple of the venue's step size, without float noise."""
    step = Decimal(str(step))
    return (Decimal(str(value)) / step).to_integral_value(ROUND_DOWN) * step


def opposite(side: str) -> str:
    return "short" if side == "long" else "long"


class Venue(ABC):
    name: str

    @abstractmethod
    async def get_price(self, instrument: str, market: str = "perp") -> float:
        """Mark price for perpetuals, last price for spot."""

    @abstractmethod
    async def place_order(
        self, instrument: str, market: str, side: str, notional_usd: float, leverage: float
    ) -> VenueOrder:
        """Open at market for about `notional_usd`. Raises VenueError when refused."""

    @abstractmethod
    async def close_position(
        self, instrument: str, market: str, side: str, size: float
    ) -> VenueOrder:
        """Close `size` of a position that was opened in direction `side`.

        Only that size is closed: the account may hold other positions in the
        same instrument that this backend did not open.
        """

    @abstractmethod
    async def get_positions(self) -> list[VenuePosition]: ...

    @abstractmethod
    async def get_balance(self, market: str = "perp") -> float:
        """USD available for new trades."""

    @abstractmethod
    async def access(self) -> Access:
        """Check the credentials and report what they allow."""

    async def close(self) -> None:  # noqa: B027
        """Release connections."""
