"""Binance testnet (the demo exchange): spot and USD-M futures over REST.

Signed with HMAC-SHA256 as the Binance API docs describe. The key goes in a
header and the secret never leaves this process; neither is logged.
"""

import hashlib
import hmac
import logging
import time
from decimal import Decimal
from typing import Any
from urllib.parse import urlencode

import httpx2 as httpx

from agents.venues.base import (
    Access,
    Venue,
    VenueError,
    VenueOrder,
    VenuePosition,
    floor_to_step,
    opposite,
)

RECV_WINDOW_MS = 10_000
log = logging.getLogger(__name__)


class BinanceVenue(Venue):
    name = "binance"

    def __init__(
        self,
        client: httpx.AsyncClient,
        spot_url: str,
        futures_url: str,
        api_key: str,
        api_secret: str,
    ) -> None:
        self._client = client
        self._spot = spot_url
        self._futures = futures_url
        self._key = api_key
        self._secret = api_secret.encode()
        self._filters: dict[tuple[str, str], dict[str, Decimal]] = {}

    def __repr__(self) -> str:  # never show the key or the secret
        return "BinanceVenue(<credentials hidden>)"

    # ------------------------------------------------------------ transport

    async def _request(
        self, method: str, url: str, params: dict[str, Any] | None = None, signed: bool = False
    ) -> Any:
        params = dict(params or {})
        headers = {}
        if signed:
            params["recvWindow"] = RECV_WINDOW_MS
            params["timestamp"] = int(time.time() * 1000)
            query = urlencode(params)
            signature = hmac.new(self._secret, query.encode(), hashlib.sha256).hexdigest()
            params["signature"] = signature
            headers["X-MBX-APIKEY"] = self._key
        try:
            response = await self._client.request(
                method, url, params=params, headers=headers, timeout=20, follow_redirects=False
            )
        except httpx.HTTPError as exc:
            raise VenueError(f"Binance did not answer ({type(exc).__name__}).") from exc
        try:
            body = response.json()
        except ValueError as exc:
            raise VenueError(f"Binance answered {response.status_code} without JSON.") from exc
        if response.status_code >= 300 or (isinstance(body, dict) and body.get("code", 0) < 0):
            message = body.get("msg") if isinstance(body, dict) else None
            raise VenueError(f"Binance refused: {message or response.status_code}")
        return body

    async def _symbol_filters(self, instrument: str, market: str) -> dict[str, Decimal]:
        """Step size, minimum quantity and minimum notional of a symbol."""
        key = (market, instrument)
        if key not in self._filters:
            if market == "perp":
                info = await self._request("GET", f"{self._futures}/fapi/v1/exchangeInfo")
            else:
                info = await self._request(
                    "GET", f"{self._spot}/api/v3/exchangeInfo", {"symbol": instrument}
                )
            for symbol in info["symbols"]:
                found = {f["filterType"]: f for f in symbol["filters"]}
                lot = found.get("MARKET_LOT_SIZE") or found["LOT_SIZE"]
                if Decimal(lot["stepSize"]) == 0:
                    lot = found["LOT_SIZE"]
                notional = found.get("MIN_NOTIONAL") or found.get("NOTIONAL") or {}
                self._filters[(market, symbol["symbol"])] = {
                    "step": Decimal(lot["stepSize"]),
                    "min_qty": Decimal(lot["minQty"]),
                    "min_notional": Decimal(
                        notional.get("notional") or notional.get("minNotional") or "0"
                    ),
                }
        if key not in self._filters:
            raise VenueError(f"Binance does not list {instrument}.")
        return self._filters[key]

    # ------------------------------------------------------------ interface

    async def get_price(self, instrument: str, market: str = "perp") -> float:
        if market == "perp":
            body = await self._request(
                "GET", f"{self._futures}/fapi/v1/premiumIndex", {"symbol": instrument}
            )
            return float(body["markPrice"])
        body = await self._request(
            "GET", f"{self._spot}/api/v3/ticker/price", {"symbol": instrument}
        )
        return float(body["price"])

    async def _quantity(self, instrument: str, market: str, notional_usd: float) -> Decimal:
        filters = await self._symbol_filters(instrument, market)
        price = await self.get_price(instrument, market)
        quantity = floor_to_step(notional_usd / price, filters["step"])
        minimum = max(filters["min_notional"], filters["min_qty"] * Decimal(str(price)))
        if quantity < filters["min_qty"] or quantity * Decimal(str(price)) < minimum:
            raise VenueError(
                f"{notional_usd:g} USD is below Binance's minimum order of about "
                f"{float(minimum):.2f} USD for {instrument}."
            )
        return quantity

    async def place_order(
        self, instrument: str, market: str, side: str, notional_usd: float, leverage: float
    ) -> VenueOrder:
        if market == "spot":
            if side != "long":
                raise VenueError("Spot cannot be shorted.")
            return await self._spot_order(instrument, "BUY", await self._quantity(
                instrument, market, notional_usd
            ), side)  # fmt: skip
        quantity = await self._quantity(instrument, market, notional_usd)
        await self._request(
            "POST",
            f"{self._futures}/fapi/v1/leverage",
            {"symbol": instrument, "leverage": max(1, int(leverage))},
            signed=True,
        )
        return await self._futures_order(
            instrument, "BUY" if side == "long" else "SELL", quantity, side, leverage, False
        )

    async def close_position(
        self, instrument: str, market: str, side: str, size: float
    ) -> VenueOrder:
        filters = await self._symbol_filters(instrument, market)
        quantity = floor_to_step(size, filters["step"])
        if quantity <= 0:
            raise VenueError("Nothing to close.")
        if market == "spot":
            return await self._spot_order(instrument, "SELL", quantity, opposite(side))
        order_side = "SELL" if side == "long" else "BUY"
        return await self._futures_order(instrument, order_side, quantity, opposite(side), 1, True)

    async def _futures_order(
        self, instrument: str, order_side: str, quantity: Decimal, side: str, leverage: float,
        reduce_only: bool,
    ) -> VenueOrder:  # fmt: skip
        params = {
            "symbol": instrument,
            "side": order_side,
            "type": "MARKET",
            "quantity": format(quantity, "f"),
            "newOrderRespType": "RESULT",
        }
        if reduce_only:
            params["reduceOnly"] = "true"
        body = await self._request("POST", f"{self._futures}/fapi/v1/order", params, signed=True)
        filled = float(body.get("executedQty") or 0)
        if filled <= 0:
            raise VenueError(f"Binance did not fill the order (status {body.get('status')}).")
        price = float(body.get("avgPrice") or 0) or await self._fill_price(instrument, body)
        return VenueOrder(
            venue=self.name,
            venue_order_id=str(body["orderId"]),
            instrument=instrument,
            market="perp",
            side=side,
            size=filled,
            price=price,
            notional_usd=round(filled * price, 2),
            leverage=float(leverage),
            placed_at=int(body.get("updateTime", time.time() * 1000)) // 1000,
        )

    async def _fill_price(self, instrument: str, order: dict[str, Any]) -> float:
        """The average fill price of a filled futures order.

        The demo exchange leaves avgPrice out of the order response, so it is
        read from the order afterwards. The order is filled either way, so this
        never fails: the mark price is the last resort.
        """
        try:
            found = await self._request(
                "GET",
                f"{self._futures}/fapi/v1/order",
                {"symbol": instrument, "orderId": order["orderId"]},
                signed=True,
            )
            price = float(found.get("avgPrice") or 0)
            if price > 0:
                return price
        except VenueError as exc:
            log.warning("could not read the fill price of a Binance order: %s", exc)
        return await self.get_price(instrument, "perp")

    async def _spot_order(
        self, instrument: str, order_side: str, quantity: Decimal, side: str
    ) -> VenueOrder:
        params = {
            "symbol": instrument,
            "side": order_side,
            "type": "MARKET",
            "quantity": format(quantity, "f"),
            "newOrderRespType": "FULL",
        }
        body = await self._request("POST", f"{self._spot}/api/v3/order", params, signed=True)
        filled = float(body.get("executedQty") or 0)
        quote = float(body.get("cummulativeQuoteQty") or 0)
        if filled <= 0 or quote <= 0:
            raise VenueError(f"Binance did not fill the order (status {body.get('status')}).")
        # A buy pays its commission in the asset bought, so less arrives than was filled.
        base = instrument.removesuffix("USDT")
        fee = sum(
            float(fill.get("commission") or 0)
            for fill in body.get("fills", [])
            if fill.get("commissionAsset") == base
        )
        return VenueOrder(
            venue=self.name,
            venue_order_id=str(body["orderId"]),
            instrument=instrument,
            market="spot",
            side=side,
            size=filled - fee if order_side == "BUY" else filled,
            price=quote / filled,
            notional_usd=round(quote, 2),
            leverage=1.0,
            placed_at=int(body.get("transactTime", time.time() * 1000)) // 1000,
        )

    async def get_positions(self) -> list[VenuePosition]:
        rows = await self._request("GET", f"{self._futures}/fapi/v3/positionRisk", signed=True)
        positions = []
        for row in rows:
            amount = float(row["positionAmt"])
            if amount == 0:
                continue
            positions.append(
                VenuePosition(
                    instrument=row["symbol"],
                    market="perp",
                    side="long" if amount > 0 else "short",
                    size=abs(amount),
                    entry_price=float(row["entryPrice"]),
                    mark_price=float(row["markPrice"]),
                    unrealized_pnl_usd=float(row["unRealizedProfit"]),
                )
            )
        return positions

    async def get_balance(self, market: str = "perp") -> float:
        if market == "perp":
            rows = await self._request("GET", f"{self._futures}/fapi/v3/balance", signed=True)
            return next((float(r["availableBalance"]) for r in rows if r["asset"] == "USDT"), 0.0)
        body = await self._request(
            "GET", f"{self._spot}/api/v3/account", {"omitZeroBalances": "true"}, signed=True
        )
        return next((float(b["free"]) for b in body["balances"] if b["asset"] == "USDT"), 0.0)

    async def access(self) -> Access:
        """Both products must accept the key. The testnet does not report key
        permissions (its /sapi endpoints do not exist), so withdrawal rights are unknown."""
        try:
            account = await self._request(
                "GET", f"{self._spot}/api/v3/account", {"omitZeroBalances": "true"}, signed=True
            )
        except VenueError as exc:
            raise VenueError(f"Spot account check failed. {exc}") from exc
        try:
            await self._request("GET", f"{self._futures}/fapi/v3/balance", signed=True)
        except VenueError as exc:
            raise VenueError(f"USD-M Futures balance check failed. {exc}") from exc
        can_trade = bool(account.get("canTrade"))
        return Access(
            can_trade=can_trade,
            can_withdraw=None,
            detail=(
                "API key accepted for spot and futures. The Binance testnet does not report "
                "key permissions: keep withdrawals switched off on the key."
                if can_trade
                else "The API key works but trading is switched off on it."
            ),
        )
