"""Derive testnet, traded with a session key.

The bot's own key (address index N of BOT_MNEMONIC) is registered by the
user as a session key of their Derive wallet. What the docs say about scopes
(docs.derive.xyz/authentication/access-scopes, read 2026-12-04):

- A session key carries protocol scopes that the protocol checks on every
  signed action. They form a tree: `trade:orderbook:perp` is enough to place
  perpetual orders; `trade:orderbook:all` and `trade:all` are wider.
- Withdrawing needs the `withdraw` scope, and only `admin` or the owner can
  withdraw or transfer to a recipient that is not whitelisted. A key without
  `withdraw`, `transfer:*` and `admin` cannot move funds out.
- A key can be limited to a list of subaccounts, has an expiry and may have
  an IP allow-list.

So the bot asks for `trade:orderbook:perp` on the selected subaccounts and refuses to
link a key that can also withdraw or transfer.

Orders go through derive-py, which signs each one (EIP-712) with the session
key. Reads that need no order signing use plain HTTP with the login headers.
"""

import logging
import time
from decimal import Decimal
from typing import Any

import httpx2 as httpx
from eth_account.messages import encode_defunct
from eth_account.signers.local import LocalAccount

from agents.venues.base import (
    Access,
    Venue,
    VenueError,
    VenueOrder,
    VenuePosition,
    floor_to_step,
    opposite,
)

log = logging.getLogger(__name__)

TRADE_SCOPES = {"admin", "trade:all", "trade:orderbook:all", "trade:orderbook:perp"}
# Scopes that can move funds out of the subaccount.
MOVE_SCOPES = {
    "admin",
    "withdraw",
    "transfer:all",
    "transfer:existing_subaccount",
    "transfer:new_subaccount",
    "transfer:different_owner_subaccount",
}
WANTED_SCOPE = "trade:orderbook:perp"
SLIPPAGE = Decimal("0.01")  # worst price accepted for a market order when Derive gives no band
SESSION_KEY_NOT_FOUND = 14026


def login_headers(wallet: str, signer: LocalAccount) -> dict[str, str]:
    """Session login: an EIP-191 signature of the time in milliseconds."""
    timestamp = str(int(time.time() * 1000))
    signature = signer.sign_message(encode_defunct(text=timestamp)).signature.hex()
    return {
        "X-DeriveWallet": wallet,
        "X-DeriveTimestamp": timestamp,
        "X-DeriveSignature": signature if signature.startswith("0x") else "0x" + signature,
    }


class DeriveVenue(Venue):
    name = "derive"

    def __init__(
        self,
        client: httpx.AsyncClient,
        api_url: str,
        wallet: str,
        subaccount_id: int,
        signer: LocalAccount,
        sdk: Any = None,
    ) -> None:
        self._client = client
        self._api = api_url
        self.wallet = wallet
        self.subaccount_id = subaccount_id
        self._signer = signer
        self._sdk = sdk  # a connected derive-py AsyncHTTPClient; made on first use

    def __repr__(self) -> str:
        return f"DeriveVenue(subaccount={self.subaccount_id}, session_key={self._signer.address})"

    # ------------------------------------------------------------ transport

    async def _rpc(self, method: str, params: dict[str, Any], private: bool = False) -> Any:
        headers = login_headers(self.wallet, self._signer) if private else {}
        try:
            response = await self._client.post(
                f"{self._api}/{method}", json=params, headers=headers, timeout=20
            )
            body = response.json()
        except (httpx.HTTPError, ValueError) as exc:
            raise VenueError(f"Derive did not answer ({type(exc).__name__}).") from exc
        if "error" in body:
            error = body["error"]
            failure = VenueError(f"Derive refused: {error.get('message')}")
            failure.code = error.get("code")  # type: ignore[attr-defined]
            raise failure
        return body["result"]

    async def _connected(self) -> Any:
        if self._sdk is None:
            from derive_py import AsyncHTTPClient
            from derive_py.data_types import Chain, ClientConfig

            sdk = AsyncHTTPClient(
                ClientConfig(
                    chain=Chain.SEPOLIA,  # the testnet; the URL check in Settings matches it
                    session_key=self._signer.key.hex(),
                    wallet=self.wallet,
                    subaccount_id=self.subaccount_id,
                )
            )
            await sdk.connect()
            self._sdk = sdk
        return self._sdk

    async def _subaccount(self) -> Any:
        sdk = await self._connected()
        try:
            return sdk.active_subaccount
        except Exception as exc:
            raise VenueError(
                f"Subaccount {self.subaccount_id} is not available to this session key."
            ) from exc

    # ------------------------------------------------------------ interface

    async def get_price(self, instrument: str, market: str = "perp") -> float:
        result = await self._rpc("public/get_ticker", {"instrument_name": instrument})
        return float(result.get("mark_price") or result["M"])

    async def _order(
        self, instrument: str, side: str, amount: Decimal, leverage: float, reduce_only: bool
    ) -> VenueOrder:
        from derive_py.data_types import Direction, OrderType

        subaccount = await self._subaccount()
        ticker = await self._rpc("public/get_ticker", {"instrument_name": instrument})
        mark = Decimal(str(ticker.get("mark_price") or ticker["M"]))
        buying = side == "long"
        # A follow trades at the market, never at the price in the bot's sentence. The order
        # takes whatever the book offers up to the edge of Derive's own price band (about 2%
        # around the mark); a tighter limit is refused on the thin testnet book.
        band = ticker.get("max_price" if buying else "min_price") or ticker.get(
            "maxp" if buying else "minp"
        )
        limit = Decimal(str(band)) if band else mark * (1 + SLIPPAGE if buying else 1 - SLIPPAGE)
        resting = ticker.get("best_ask_amount" if buying else "best_bid_amount")
        if resting is None:
            resting = ticker.get("A" if buying else "B")
        if resting is not None and Decimal(str(resting)) <= 0:
            raise VenueError(
                f"Nobody is {'selling' if buying else 'buying'} {instrument} on Derive testnet "
                f"right now, so a market {'buy' if buying else 'sell'} cannot fill. Try again in "
                "a moment."
            )
        try:
            created = await subaccount.orders.create(
                amount=amount,
                direction=Direction.buy if buying else Direction.sell,
                instrument_name=instrument,
                limit_price=limit,
                order_type=OrderType.market,
                reduce_only=reduce_only,
            )
        except Exception as exc:
            raise VenueError(f"Derive refused the order: {exc}") from exc
        order = created.order
        filled = float(order.filled_amount)
        if filled <= 0:
            raise VenueError(
                f"Derive did not fill the order ({order.order_status}): no liquidity inside "
                "Derive's price band."
            )
        price = float(order.average_price)
        return VenueOrder(
            venue=self.name,
            venue_order_id=str(order.order_id),
            instrument=instrument,
            market="perp",
            side=side,
            size=filled,
            price=price,
            notional_usd=round(filled * price, 2),
            leverage=float(leverage),
            placed_at=int(order.creation_timestamp) // 1000,
            subaccount_id=self.subaccount_id,
        )

    async def place_order(
        self, instrument: str, market: str, side: str, notional_usd: float, leverage: float
    ) -> VenueOrder:
        if market != "perp":
            raise VenueError("On Derive the bots trade perpetuals only.")
        details = await self._rpc("public/get_instrument", {"instrument_name": instrument})
        price = await self.get_price(instrument)
        amount = floor_to_step(notional_usd / price, details["amount_step"])
        minimum = Decimal(details["minimum_amount"])
        if amount < minimum:
            raise VenueError(
                f"{notional_usd:g} USD is below Derive's minimum order of {minimum.normalize():f} "
                f"{instrument.split('-')[0]} (about {float(minimum) * price:.0f} USD)."
            )
        selected = await self.select_subaccount(instrument, details)
        venue = self if selected == self.subaccount_id else self.for_subaccount(selected)
        try:
            return await venue._order(instrument, side, amount, leverage, reduce_only=False)
        finally:
            if venue is not self:
                try:
                    await venue.close()
                except Exception:
                    log.exception("closing Derive connection failed")

    # ------------------------------------------------------------ risk universes

    def for_subaccount(self, subaccount_id: int) -> "DeriveVenue":
        return DeriveVenue(self._client, self._api, self.wallet, subaccount_id, self._signer)

    async def select_subaccount(self, instrument: str, details: dict[str, Any]) -> int:
        """Select a permitted subaccount in the instrument's risk universe."""
        result = await self._rpc("private/session_keys", {"wallet": self.wallet}, private=True)
        key = next(
            (
                row
                for row in result["public_session_keys"]
                if row["public_session_key"].lower() == self._signer.address.lower()
                and row["expiry_sec"] > time.time()
            ),
            None,
        )
        if key is None:
            raise VenueError("The bot's Derive session key is expired. Reconnect Derive.")
        scopes = set(key.get("protocol_scopes") or [])
        if not scopes & TRADE_SCOPES or scopes & MOVE_SCOPES:
            raise VenueError("The bot's Derive permissions have changed. Reconnect Derive.")
        ids = key.get("subaccount_ids") or [self.subaccount_id]
        wanted = details.get("risk_universe_id")
        if wanted is None:
            raise VenueError(f"Derive did not report the risk universe for {instrument}.")
        candidates = []
        for account in sorted(set(ids)):
            info = await self._rpc(
                "private/get_subaccount", {"subaccount_id": account}, private=True
            )
            universe = info.get("risk_universe_id")
            if universe is not None and int(universe) == int(wanted):
                candidates.append((float(info.get("subaccount_value") or 0), -int(account)))
        if not candidates:
            names = await self._universe_names()
            name = names.get(int(wanted), f"number {wanted}")
            raise VenueError(
                f"No authorized Derive subaccount matches {instrument} ({name}). "
                "Create and fund one on Derive, then reconnect."
            )
        return -max(candidates)[1]

    async def _universe_names(self) -> dict[int, str]:
        try:
            result = await self._rpc("public/get_risk_universes", {})
        except VenueError:
            return {}
        rows = result.get("risk_universes", []) if isinstance(result, dict) else result
        return {int(row["risk_universe_id"]): row["name"] for row in rows if row.get("name")}

    async def universe(self) -> tuple[int, str] | None:
        """The risk universe of the linked subaccount, as (id, name)."""
        result = await self._rpc(
            "private/get_subaccount", {"subaccount_id": self.subaccount_id}, private=True
        )
        mine = result.get("risk_universe_id")
        if mine is None:
            return None
        names = await self._universe_names()
        return int(mine), names.get(int(mine), f"number {mine}")

    async def _check_universe(self, instrument: str, details: dict[str, Any]) -> None:
        """Derive keeps subaccounts and markets in separate risk universes, and a
        subaccount trades only the markets of its own. Derive answers a market order
        across universes with a bare "Internal error" (seen on testnet, 2026-12-04),
        so the mismatch is caught here and explained."""
        wanted = details.get("risk_universe_id")
        if wanted is None:
            return
        mine = await self.universe()
        if mine is None or mine[0] == int(wanted):
            return
        names = await self._universe_names()
        other = names.get(int(wanted), f"number {wanted}")
        raise VenueError(
            f"Derive subaccount {self.subaccount_id} is in the {mine[1]} risk universe and "
            f"cannot trade {instrument}, which is in the {other} universe. Link a subaccount "
            f"of the {other} universe to trade it."
        )

    async def close_position(
        self, instrument: str, market: str, side: str, size: float
    ) -> VenueOrder:
        details = await self._rpc("public/get_instrument", {"instrument_name": instrument})
        amount = floor_to_step(size, details["amount_step"])
        if amount <= 0:
            raise VenueError("Nothing to close.")
        return await self._order(instrument, opposite(side), amount, 1, reduce_only=True)

    async def get_positions(self) -> list[VenuePosition]:
        result = await self._rpc(
            "private/get_positions", {"subaccount_id": self.subaccount_id}, private=True
        )
        positions = []
        for row in result["positions"]:
            amount = float(row["amount"])
            if amount == 0:
                continue
            positions.append(
                VenuePosition(
                    instrument=row["instrument_name"],
                    market="perp" if row.get("instrument_type") == "perp" else "option",
                    side="long" if amount > 0 else "short",
                    size=abs(amount),
                    entry_price=float(row["average_price"]),
                    mark_price=float(row["mark_price"]),
                    unrealized_pnl_usd=float(row["unrealized_pnl"]),
                )
            )
        return positions

    async def get_balance(self, market: str = "perp") -> float:
        result = await self._rpc(
            "private/get_subaccount", {"subaccount_id": self.subaccount_id}, private=True
        )
        return float(result["subaccount_value"])

    async def registered(self) -> bool:
        """Is the bot address a session key of the wallet? Public, needs no login."""
        try:
            result = await self._rpc(
                "public/get_wallets_from_session_key",
                {"public_session_key": self._signer.address},
            )
        except VenueError as exc:
            if getattr(exc, "code", None) == SESSION_KEY_NOT_FOUND:
                return False
            raise
        return self.wallet.lower() in {wallet.lower() for wallet in result["wallets"]}

    async def access(self) -> Access:
        result = await self._rpc("private/session_keys", {"wallet": self.wallet}, private=True)
        mine = next(
            (
                key
                for key in result["public_session_keys"]
                if key["public_session_key"].lower() == self._signer.address.lower()
                and key["expiry_sec"] > time.time()
            ),
            None,
        )
        if mine is None:
            return Access(False, None, "The bot address is not an active session key.")
        scopes = set(mine.get("protocol_scopes") or [])
        subaccounts = mine.get("subaccount_ids") or []
        if subaccounts and self.subaccount_id not in subaccounts:
            return Access(
                False, bool(scopes & MOVE_SCOPES),
                f"The session key is not allowed on subaccount {self.subaccount_id}.",
            )  # fmt: skip
        can_trade = bool(scopes & TRADE_SCOPES)
        can_move = bool(scopes & MOVE_SCOPES)
        if can_move:
            detail = (
                "This session key can also withdraw or transfer funds. Register it again with "
                f"only the {WANTED_SCOPE} scope."
            )
        elif can_trade:
            detail = "Session key accepted: it can trade perpetuals and cannot withdraw."
            try:
                universe = await self.universe()
            except VenueError:
                universe = None
            if universe is not None:
                detail += (
                    f" Subaccount {self.subaccount_id} is in Derive's {universe[1]} risk "
                    "universe: it can follow calls only on that universe's markets."
                )
        else:
            detail = f"The session key cannot trade. Register it with the {WANTED_SCOPE} scope."
        return Access(can_trade, can_move, detail)

    async def close(self) -> None:
        if self._sdk is not None:
            await self._sdk.disconnect()
            self._sdk = None
