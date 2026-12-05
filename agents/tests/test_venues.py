"""Both venues against faked HTTP: request signing, sizing, minimums and errors."""

import hashlib
import hmac
import json
import logging
import time
from decimal import Decimal
from types import SimpleNamespace

import httpx2 as httpx
import pytest
from eth_account import Account
from eth_account.messages import encode_defunct

from agents.keys import bot_account
from agents.logs import configure_logging
from agents.tests.helpers import TEST_MNEMONIC
from agents.vault import Vault, VaultError
from agents.venues.base import VenueError, floor_to_step
from agents.venues.binance import BinanceVenue
from agents.venues.derive import DeriveVenue, login_headers

pytestmark = pytest.mark.anyio

SPOT = "https://demo-api.binance.com"
FUTURES = "https://demo-fapi.binance.com"
DERIVE = "https://testnet.api.derive.xyz/v3"
KEY, SECRET = "k" * 64, "s" * 64
WALLET = "0x70997970C51812dc3A010C7d01b50e0d17dc79C8"


def test_floor_to_step_has_no_float_noise():
    assert floor_to_step(0.123456, "0.001") == Decimal("0.123")
    assert floor_to_step(37.9, "1") == Decimal("37")
    assert floor_to_step(0.3, "0.1") == Decimal("0.3")  # 0.3 / 0.1 is 2.9999 in floats
    assert format(floor_to_step(0.00012999, "0.00001000"), "f") == "0.00012000"


def test_vault_round_trip():
    vault = Vault("one two three")
    sealed = vault.seal("my-api-secret")
    assert "my-api-secret" not in sealed and vault.open(sealed) == "my-api-secret"
    assert vault.seal("my-api-secret") != sealed  # a fresh nonce each time
    with pytest.raises(VaultError):
        Vault("another mnemonic").open(sealed)
    with pytest.raises(VaultError):
        Vault("")


def test_request_urls_are_not_logged():
    # They can carry a token or a request signature.
    configure_logging()
    for name in ("httpx2", "httpx", "aiohttp"):
        assert not logging.getLogger(name).isEnabledFor(logging.INFO)


# ---------------------------------------------------------------- Binance


class Binance:
    """A fake of the two Binance hosts. Records every request."""

    def __init__(self):
        self.requests: list[httpx.Request] = []
        self.fail: dict[str, httpx.Response] = {}
        self.order_reply: dict = {}

    def paths(self):
        return [f"{r.method} {r.url.path}" for r in self.requests]

    def last(self, path):
        return next(r for r in reversed(self.requests) if r.url.path == path)

    def __call__(self, request: httpx.Request) -> httpx.Response:
        self.requests.append(request)
        path = request.url.path
        if path in self.fail:
            if self.fail[path] is not None:
                return self.fail[path]
            if request.method == "GET":  # None: only reads of this path fail
                return httpx.Response(500, json={"code": -1000, "msg": "unknown"})
        params = request.url.params
        if path == "/fapi/v1/exchangeInfo":
            return httpx.Response(200, json={"symbols": [
                {"symbol": "DOGEUSDT", "filters": [
                    {"filterType": "LOT_SIZE", "stepSize": "1", "minQty": "1"},
                    {"filterType": "MARKET_LOT_SIZE", "stepSize": "1", "minQty": "1"},
                    {"filterType": "MIN_NOTIONAL", "notional": "5"}]},
                {"symbol": "ETHUSDT", "filters": [
                    {"filterType": "LOT_SIZE", "stepSize": "0.001", "minQty": "0.001"},
                    {"filterType": "MARKET_LOT_SIZE", "stepSize": "0.001", "minQty": "0.001"},
                    {"filterType": "MIN_NOTIONAL", "notional": "20"}]},
            ]})  # fmt: skip
        if path == "/api/v3/exchangeInfo":
            return httpx.Response(200, json={"symbols": [
                {"symbol": "BTCUSDT", "filters": [
                    {"filterType": "LOT_SIZE", "stepSize": "0.00001000", "minQty": "0.00001000"},
                    {"filterType": "NOTIONAL", "minNotional": "5.00000000"}]},
            ]})  # fmt: skip
        if path == "/fapi/v1/premiumIndex":
            price = {"DOGEUSDT": "0.0550", "ETHUSDT": "1600.00"}[params["symbol"]]
            return httpx.Response(200, json={"symbol": params["symbol"], "markPrice": price})
        if path == "/api/v3/ticker/price":
            return httpx.Response(200, json={"symbol": "BTCUSDT", "price": "50000.00"})
        if path == "/fapi/v1/leverage":
            return httpx.Response(200, json={"leverage": int(params["leverage"])})
        if path == "/fapi/v1/order" and request.method == "GET":
            return httpx.Response(200, json={"orderId": 4242, "avgPrice": "0.055210"})
        if path == "/fapi/v1/order":
            reply = {
                "orderId": 4242, "status": "FILLED", "executedQty": params["quantity"],
                "avgPrice": "0.0551", "updateTime": 1_800_000_000_000,
            }  # fmt: skip
            return httpx.Response(200, json={**reply, **self.order_reply})
        if path == "/api/v3/order":
            quantity = float(params["quantity"])
            return httpx.Response(200, json={
                "orderId": 77, "status": "FILLED", "executedQty": params["quantity"],
                "cummulativeQuoteQty": str(quantity * 50010), "transactTime": 1_800_000_000_000,
                "fills": [{"commission": "0.00000020", "commissionAsset": "BTC"}],
            })  # fmt: skip
        if path == "/fapi/v3/positionRisk":
            return httpx.Response(200, json=[
                {"symbol": "ETHUSDT", "positionAmt": "0.050", "entryPrice": "1592.7",
                 "markPrice": "1600.0", "unRealizedProfit": "0.365"},
                {"symbol": "DOGEUSDT", "positionAmt": "-120", "entryPrice": "0.056",
                 "markPrice": "0.055", "unRealizedProfit": "0.12"},
                {"symbol": "BTCUSDT", "positionAmt": "0", "entryPrice": "0", "markPrice": "5",
                 "unRealizedProfit": "0"},
            ])  # fmt: skip
        if path == "/fapi/v3/balance":
            return httpx.Response(200, json=[
                {"asset": "BNB", "availableBalance": "0"},
                {"asset": "USDT", "balance": "5000", "availableBalance": "4990.27"},
            ])  # fmt: skip
        if path == "/api/v3/account":
            return httpx.Response(200, json={
                "canTrade": True, "canWithdraw": True,
                "balances": [{"asset": "USDT", "free": "4900.06"}],
            })  # fmt: skip
        return httpx.Response(404, json={"code": -1, "msg": "no such path"})


@pytest.fixture
def exchange():
    return Binance()


@pytest.fixture
async def binance(exchange):
    async with httpx.AsyncClient(transport=httpx.MockTransport(exchange)) as client:
        yield BinanceVenue(client, SPOT, FUTURES, KEY, SECRET)


async def test_binance_signs_requests_and_keeps_the_secret_out(binance, exchange):
    assert await binance.get_balance() == 4990.27
    request = exchange.last("/fapi/v3/balance")
    assert request.headers["X-MBX-APIKEY"] == KEY
    query = request.url.query.decode()
    payload, signature = query.rsplit("&signature=", 1)
    assert signature == hmac.new(SECRET.encode(), payload.encode(), hashlib.sha256).hexdigest()
    assert abs(int(request.url.params["timestamp"]) - time.time() * 1000) < 5000
    assert SECRET not in str(request.url) and KEY not in str(request.url)
    assert KEY not in repr(binance) and SECRET not in repr(binance)

    await binance.get_price("DOGEUSDT")  # public data is not signed
    public = exchange.last("/fapi/v1/premiumIndex")
    assert "signature" not in public.url.params and "X-MBX-APIKEY" not in public.headers


async def test_binance_futures_order_sets_leverage_and_rounds_down(binance, exchange):
    order = await binance.place_order("DOGEUSDT", "perp", "short", 6.6, 3)
    assert exchange.paths()[-2:] == ["POST /fapi/v1/leverage", "POST /fapi/v1/order"]
    assert exchange.last("/fapi/v1/leverage").url.params["leverage"] == "3"
    sent = exchange.last("/fapi/v1/order").url.params
    assert (sent["symbol"], sent["side"], sent["type"]) == ("DOGEUSDT", "SELL", "MARKET")
    assert sent["quantity"] == "120" and "reduceOnly" not in sent  # 6.6 / 0.055 = 120
    assert order.venue_order_id == "4242" and order.side == "short"
    assert (order.size, order.price, order.notional_usd) == (120.0, 0.0551, 6.61)
    assert order.placed_at == 1_800_000_000

    await binance.place_order("DOGEUSDT", "perp", "long", 6.59, 2)
    assert exchange.last("/fapi/v1/order").url.params["quantity"] == "119"
    assert exchange.last("/fapi/v1/order").url.params["side"] == "BUY"


async def test_binance_reads_the_fill_price_when_the_response_leaves_it_out(binance, exchange):
    # The demo exchange answers a market order without avgPrice (seen on 2026-12-04).
    exchange.order_reply = {"avgPrice": None}
    order = await binance.place_order("DOGEUSDT", "perp", "long", 8.0, 2)
    assert exchange.paths()[-2:] == ["POST /fapi/v1/order", "GET /fapi/v1/order"]
    assert (order.size, order.price, order.notional_usd) == (145.0, 0.05521, 8.01)

    # If that lookup fails too the order is still reported: it is filled.
    exchange.fail["/fapi/v1/order"] = None
    order = await binance.close_position("DOGEUSDT", "perp", "long", 145.0)
    assert (order.size, order.price) == (145.0, 0.055)


async def test_binance_refuses_orders_below_the_minimum(binance, exchange):
    with pytest.raises(VenueError, match="below Binance's minimum order of about 5.00 USD"):
        await binance.place_order("DOGEUSDT", "perp", "long", 4.0, 2)
    with pytest.raises(VenueError, match="20.00 USD"):
        await binance.place_order("ETHUSDT", "perp", "long", 10.0, 2)
    with pytest.raises(VenueError, match="does not list"):
        await binance.place_order("PEPEUSDT", "perp", "long", 10.0, 2)
    assert "POST /fapi/v1/order" not in exchange.paths()


async def test_binance_close_only_reduces_by_the_size_it_opened(binance, exchange):
    order = await binance.close_position("DOGEUSDT", "perp", "short", 120.0)
    sent = exchange.last("/fapi/v1/order").url.params
    assert (sent["side"], sent["quantity"], sent["reduceOnly"]) == ("BUY", "120", "true")
    assert order.side == "long"
    await binance.close_position("ETHUSDT", "perp", "long", 0.0129)
    sent = exchange.last("/fapi/v1/order").url.params
    assert (sent["side"], sent["quantity"]) == ("SELL", "0.012")
    with pytest.raises(VenueError, match="Nothing to close"):
        await binance.close_position("ETHUSDT", "perp", "long", 0.0004)


async def test_binance_spot_buy_and_sell(binance, exchange):
    order = await binance.place_order("BTCUSDT", "spot", "long", 6.0, 1)
    sent = exchange.last("/api/v3/order").url.params
    assert (sent["side"], sent["quantity"]) == ("BUY", "0.00012000")
    assert order.market == "spot" and order.price == pytest.approx(50010)
    assert order.size == pytest.approx(0.00012 - 0.0000002)  # the fee came out of the BTC
    assert order.notional_usd == 6.0

    await binance.close_position("BTCUSDT", "spot", "long", order.size)
    sent = exchange.last("/api/v3/order").url.params
    assert (sent["side"], sent["quantity"]) == ("SELL", "0.00011000")

    with pytest.raises(VenueError, match="cannot be shorted"):
        await binance.place_order("BTCUSDT", "spot", "short", 6.0, 1)


async def test_binance_positions_balance_and_access(binance):
    positions = await binance.get_positions()
    assert [(p.instrument, p.side, p.size) for p in positions] == [
        ("ETHUSDT", "long", 0.05),
        ("DOGEUSDT", "short", 120.0),
    ]
    assert await binance.get_balance("spot") == 4900.06
    assert await binance.get_price("BTCUSDT", "spot") == 50000.0
    access = await binance.access()
    assert access.can_trade and access.can_withdraw is None
    assert "withdrawals switched off" in access.detail


async def test_binance_errors_become_venue_errors(binance, exchange):
    exchange.fail["/fapi/v3/balance"] = httpx.Response(
        401, json={"code": -2015, "msg": "Invalid API-key, IP, or permissions for action"}
    )
    with pytest.raises(VenueError, match="USD-M Futures balance check failed.*Invalid API-key"):
        await binance.access()
    exchange.fail["/api/v3/account"] = httpx.Response(
        401, json={"code": -2015, "msg": "Invalid IP"}
    )
    with pytest.raises(VenueError, match="Spot account check failed.*Invalid IP"):
        await binance.access()
    exchange.fail["/fapi/v1/order"] = httpx.Response(
        400, json={"code": -2019, "msg": "Margin is insufficient."}
    )
    with pytest.raises(VenueError, match="Margin is insufficient"):
        await binance.place_order("DOGEUSDT", "perp", "long", 10, 2)
    del exchange.fail["/fapi/v1/order"]
    exchange.order_reply = {"executedQty": "0", "status": "EXPIRED"}
    with pytest.raises(VenueError, match="did not fill"):
        await binance.place_order("DOGEUSDT", "perp", "long", 10, 2)
    exchange.fail["/fapi/v1/premiumIndex"] = httpx.Response(502, text="bad gateway")
    with pytest.raises(VenueError, match="without JSON"):
        await binance.get_price("DOGEUSDT")


# ---------------------------------------------------------------- Derive


class Sdk:
    """Stands in for a connected derive-py client."""

    def __init__(self):
        self.orders = []
        self.filled = None  # None: fill everything
        self.disconnected = False
        self.active_subaccount = SimpleNamespace(orders=SimpleNamespace(create=self.create))

    async def create(self, **order):
        self.orders.append(order)
        filled = order["amount"] if self.filled is None else self.filled
        return SimpleNamespace(
            order=SimpleNamespace(
                order_id="ord-1",
                filled_amount=filled,
                average_price=Decimal("1553.2"),
                order_status="filled" if filled else "cancelled",
                creation_timestamp=1_800_000_000_000,
            )  # fmt: skip
        )

    async def disconnect(self):
        self.disconnected = True


class DeriveApi:
    def __init__(self, signer):
        self.signer = signer
        self.requests: list[httpx.Request] = []
        self.wallets = [WALLET]
        self.keys = [self.key(["trade:orderbook:perp"])]
        self.universe = 1  # of the subaccount; the instruments are in universe 1
        self.accounts = {}

    def key(self, scopes, subaccounts=(), expiry=None, address=None):
        return {
            "public_session_key": address or self.signer.address,
            "protocol_scopes": scopes,
            "offchain_scopes": [],
            "subaccount_ids": list(subaccounts),
            "expiry_sec": expiry or int(time.time()) + 86400,
        }

    def __call__(self, request: httpx.Request) -> httpx.Response:
        self.requests.append(request)
        method = request.url.path.removeprefix("/v3/")
        body = json.loads(request.content)

        def ok(result):
            return httpx.Response(200, json={"id": "1", "result": result})

        if method == "public/get_ticker":
            return ok({"M": "1552.84", "I": "1552.56", "minp": "1522.41", "maxp": "1583.9"})
        if method == "public/get_instrument":
            return ok(
                {"amount_step": "0.001", "minimum_amount": "0.1", "tick_size": "0.01",
                 "risk_universe_id": 1}
            )  # fmt: skip
        if method == "public/get_risk_universes":
            return ok([{"risk_universe_id": 1, "name": "PRIME"},
                       {"risk_universe_id": 4, "name": "RWA"}])  # fmt: skip
        if method == "public/get_wallets_from_session_key":
            assert body == {"public_session_key": self.signer.address}
            if not self.wallets:
                return httpx.Response(200, json={"error": {"code": 14026, "message": "Not found"}})
            return ok({"wallets": self.wallets})
        if method == "private/session_keys":
            return ok({"public_session_keys": self.keys})
        if method == "private/get_positions":
            return ok({"positions": [
                {"instrument_name": "ETH-PERP", "instrument_type": "perp", "amount": "-0.3",
                 "average_price": "1560", "mark_price": "1552.84", "unrealized_pnl": "2.1"},
                {"instrument_name": "BTC-PERP", "instrument_type": "perp", "amount": "0",
                 "average_price": "0", "mark_price": "50000", "unrealized_pnl": "0"},
            ]})  # fmt: skip
        if method == "private/get_subaccount":
            return ok(
                {
                    "subaccount_id": body["subaccount_id"],
                    "subaccount_value": "812.5",
                    "risk_universe_id": self.accounts.get(body["subaccount_id"], self.universe),
                }
            )
        return httpx.Response(200, json={"error": {"code": -32601, "message": "Method not found"}})


@pytest.fixture
def signer():
    return bot_account(TEST_MNEMONIC, 5)


@pytest.fixture
def derive_api(signer):
    return DeriveApi(signer)


@pytest.fixture
def sdk():
    return Sdk()


@pytest.fixture
async def derive(derive_api, signer, sdk):
    async with httpx.AsyncClient(transport=httpx.MockTransport(derive_api)) as client:
        yield DeriveVenue(client, DERIVE, WALLET, 9, signer, sdk=sdk)


def test_login_headers_are_a_signed_timestamp(signer):
    headers = login_headers(WALLET, signer)
    assert headers["X-DeriveWallet"] == WALLET
    assert abs(int(headers["X-DeriveTimestamp"]) - time.time() * 1000) < 5000
    recovered = Account.recover_message(
        encode_defunct(text=headers["X-DeriveTimestamp"]), signature=headers["X-DeriveSignature"]
    )
    assert recovered == signer.address


async def test_derive_knows_whether_the_bot_is_a_session_key(derive, derive_api):
    assert await derive.registered()
    derive_api.wallets = ["0x" + "11" * 20]
    assert not await derive.registered()
    derive_api.wallets = []  # Derive answers with error 14026
    assert not await derive.registered()
    assert "X-DeriveSignature" not in derive_api.requests[-1].headers  # a public call


@pytest.mark.parametrize(
    ("scopes", "can_trade", "can_withdraw", "word"),
    [
        (["trade:orderbook:perp"], True, False, "cannot withdraw"),
        (["trade:all"], True, False, "cannot withdraw"),
        (["trade:orderbook:perp", "withdraw"], True, True, "can also withdraw"),
        (["admin"], True, True, "can also withdraw"),
        (["trade:orderbook:all", "transfer:existing_subaccount"], True, True, "can also"),
        (["trade:orderbook:option"], False, False, "cannot trade"),
        ([], False, False, "cannot trade"),
    ],
)
async def test_derive_reads_the_session_key_scopes(
    derive, derive_api, scopes, can_trade, can_withdraw, word
):
    derive_api.keys = [derive_api.key(["admin"], address="0x" + "22" * 20), derive_api.key(scopes)]
    access = await derive.access()
    assert (access.can_trade, access.can_withdraw) == (can_trade, can_withdraw)
    assert word in access.detail
    listed = next(r for r in derive_api.requests if r.url.path.endswith("private/session_keys"))
    assert listed.headers["X-DeriveWallet"] == WALLET  # a private call


async def test_derive_rejects_a_key_for_another_subaccount_or_an_expired_one(derive, derive_api):
    derive_api.keys = [derive_api.key(["trade:orderbook:perp"], subaccounts=[7, 8])]
    access = await derive.access()
    assert not access.can_trade and "subaccount 9" in access.detail
    derive_api.keys = [derive_api.key(["trade:orderbook:perp"], subaccounts=[9])]
    assert (await derive.access()).can_trade
    derive_api.keys = [derive_api.key(["trade:orderbook:perp"], expiry=int(time.time()) - 5)]
    access = await derive.access()
    assert not access.can_trade and "not an active session key" in access.detail


async def test_derive_market_order_is_sized_and_capped_at_the_price_band(derive, sdk):
    order = await derive.place_order("ETH-PERP", "perp", "long", 200.0, 3)
    (sent,) = sdk.orders
    assert sent["instrument_name"] == "ETH-PERP" and sent["direction"] == "buy"
    assert sent["amount"] == Decimal("0.128")  # 200 / 1552.84, down to the 0.001 step
    assert sent["limit_price"] == Decimal("1583.9")  # Derive's own upper band, not 1%
    assert sent["order_type"] == "market" and sent["reduce_only"] is False
    assert (order.size, order.price, order.venue_order_id) == (0.128, 1553.2, "ord-1")
    assert order.notional_usd == 198.81 and order.leverage == 3 and order.side == "long"

    await derive.place_order("ETH-PERP", "perp", "short", 200.0, 3)
    assert sdk.orders[-1]["direction"] == "sell"
    assert sdk.orders[-1]["limit_price"] == Decimal("1522.41")


async def test_derive_says_so_when_the_book_has_no_other_side(derive, sdk):
    rpc = derive._rpc

    async def empty_asks(method, params, private=False):
        result = await rpc(method, params, private)
        if method == "public/get_ticker":  # seen for real on testnet: bids, and no asks
            result = {**result, "A": "0", "a": "0", "B": "5", "b": "1550.42"}
        return result

    derive._rpc = empty_asks
    with pytest.raises(VenueError) as caught:
        await derive.place_order("ETH-PERP", "perp", "long", 200.0, 3)
    assert "Nobody is selling ETH-PERP on Derive testnet right now" in str(caught.value)
    assert sdk.orders == []
    await derive.place_order("ETH-PERP", "perp", "short", 200.0, 3)  # the bids are there
    assert len(sdk.orders) == 1


async def test_derive_refuses_a_market_outside_the_subaccounts_risk_universe(
    derive, derive_api, sdk
):
    derive_api.universe = 4  # seen for real: an RWA subaccount asked to trade ETH-PERP
    with pytest.raises(VenueError) as caught:
        await derive.place_order("ETH-PERP", "perp", "long", 200.0, 3)
    assert str(caught.value) == (
        "No authorized Derive subaccount matches ETH-PERP (PRIME). "
        "Create and fund one on Derive, then reconnect."
    )
    assert sdk.orders == []  # nothing was sent to the exchange
    access = await derive.access()
    assert access.can_trade and "Derive's RWA risk universe" in access.detail

    derive_api.universe = 1
    assert (await derive.place_order("ETH-PERP", "perp", "long", 200.0, 3)).size > 0


async def test_derive_minimum_order_and_unfilled_orders(derive, sdk):
    with pytest.raises(VenueError, match=r"below Derive's minimum order of 0.1 ETH \(about 155"):
        await derive.place_order("ETH-PERP", "perp", "long", 75.0, 3)
    with pytest.raises(VenueError, match="perpetuals only"):
        await derive.place_order("ETH-PERP", "spot", "long", 500.0, 1)
    assert sdk.orders == []
    sdk.filled = Decimal("0")
    with pytest.raises(VenueError, match="did not fill"):
        await derive.place_order("ETH-PERP", "perp", "long", 200.0, 3)


async def test_derive_close_positions_balance(derive, sdk):
    order = await derive.close_position("ETH-PERP", "perp", "long", 0.128)
    sent = sdk.orders[-1]
    assert (sent["direction"], sent["amount"], sent["reduce_only"]) == (
        "sell", Decimal("0.128"), True,
    )  # fmt: skip
    assert order.side == "short"
    (position,) = await derive.get_positions()
    assert (position.instrument, position.side, position.size) == ("ETH-PERP", "short", 0.3)
    assert await derive.get_balance() == 812.5
    assert await derive.get_price("ETH-PERP") == 1552.84
    await derive.close()
    assert sdk.disconnected


async def test_derive_routes_using_live_instrument_and_account_universes(derive, derive_api):
    derive_api.keys = [derive_api.key(["trade:orderbook:perp"], subaccounts=[9, 10, 11])]
    derive_api.accounts = {9: 4, 10: 1, 11: 2}
    assert await derive.select_subaccount("ETH-PERP", {"risk_universe_id": 1}) == 10
    assert await derive.select_subaccount("DOGE-PERP", {"risk_universe_id": 2}) == 11
    assert await derive.select_subaccount("NVDA-PERP", {"risk_universe_id": 4}) == 9
    with pytest.raises(VenueError, match="did not report"):
        await derive.select_subaccount("ETH-PERP", {})
    derive_api.keys = [derive_api.key(["trade:orderbook:perp", "withdraw"], subaccounts=[10])]
    with pytest.raises(VenueError, match="permissions have changed"):
        await derive.select_subaccount("ETH-PERP", {"risk_universe_id": 1})


async def test_derive_order_records_the_selected_subaccount(derive, derive_api, monkeypatch):
    derive_api.keys = [derive_api.key(["trade:orderbook:perp"], subaccounts=[9, 10])]
    derive_api.accounts = {9: 4, 10: 1}
    selected_sdk = Sdk()
    monkeypatch.setattr(
        derive,
        "for_subaccount",
        lambda account: DeriveVenue(
            derive._client, derive._api, derive.wallet, account, derive._signer, sdk=selected_sdk
        ),
    )
    order = await derive.place_order("ETH-PERP", "perp", "short", 200.0, 3)
    assert order.subaccount_id == 10
    assert selected_sdk.orders[0]["instrument_name"] == "ETH-PERP"
    assert selected_sdk.disconnected
