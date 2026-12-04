"""Integration tests: place and close one tiny order on each testnet venue.

Skipped unless RUN_LIVE=1 and the operator's credentials are in .env:

    RUN_LIVE=1 uv run --project agents pytest agents/tests/test_live_venues.py -v

Binance: BINANCE_API_KEY and BINANCE_SECRET_KEY of a demo (testnet) account.
Derive: WALLET (a Derive testnet account) with bot number DERIVE_TEST_BOT_INDEX
of BOT_MNEMONIC registered as a session key with the trade:orderbook:perp
scope; DERIVE_SUBACCOUNT_ID picks the subaccount (default: the wallet's first).
"""

import os

import pytest

from agents.config import Settings
from agents.data.http import new_client
from agents.keys import bot_account
from agents.venues.binance import BinanceVenue
from agents.venues.derive import DeriveVenue

pytestmark = [
    pytest.mark.anyio,
    pytest.mark.skipif(os.environ.get("RUN_LIVE") != "1", reason="set RUN_LIVE=1 to trade"),
]

SETTINGS = Settings()  # the developer's .env


@pytest.fixture
async def binance():
    key = SETTINGS.binance_api_key.get_secret_value()
    secret = SETTINGS.binance_secret_key.get_secret_value()
    if not key or not secret:
        pytest.skip("BINANCE_API_KEY and BINANCE_SECRET_KEY are not set")
    async with new_client() as client:
        yield BinanceVenue(
            client, SETTINGS.binance_spot_base_url, SETTINGS.binance_futures_base_url, key, secret
        )


def held(positions, instrument: str) -> float:
    """Signed size of the position in one instrument."""
    return sum(
        p.size if p.side == "long" else -p.size for p in positions if p.instrument == instrument
    )


async def test_binance_futures_tiny_order_round_trip(binance):
    access = await binance.access()
    assert access.can_trade, access.detail
    assert await binance.get_balance() > 10
    before = held(await binance.get_positions(), "DOGEUSDT")

    order = await binance.place_order("DOGEUSDT", "perp", "long", 8.0, 2)
    assert order.size > 0 and 5 <= order.notional_usd <= 9
    assert held(await binance.get_positions(), "DOGEUSDT") == pytest.approx(before + order.size)

    closing = await binance.close_position("DOGEUSDT", "perp", "long", order.size)
    assert closing.size == pytest.approx(order.size) and closing.side == "short"
    assert held(await binance.get_positions(), "DOGEUSDT") == pytest.approx(before)


async def test_binance_spot_tiny_order_round_trip(binance):
    order = await binance.place_order("BTCUSDT", "spot", "long", 8.0, 1)
    assert order.size > 0 and 5 <= order.notional_usd <= 9
    closing = await binance.close_position("BTCUSDT", "spot", "long", order.size)
    assert closing.size == pytest.approx(order.size, rel=0.2)


async def test_derive_tiny_order_round_trip():
    mnemonic = SETTINGS.bot_mnemonic.get_secret_value()
    if not mnemonic or not SETTINGS.wallet:
        pytest.skip("BOT_MNEMONIC and WALLET are not set")
    signer = bot_account(mnemonic, SETTINGS.derive_test_bot_index)
    async with new_client() as client:
        subaccount = SETTINGS.derive_subaccount_id
        if subaccount is None:
            response = await client.post(
                f"{SETTINGS.derive_api_url}/public/get_subaccounts",
                json={"wallet": SETTINGS.wallet},
            )
            ids = response.json().get("result", {}).get("subaccount_ids", [])
            if not ids:
                pytest.skip("WALLET has no Derive testnet subaccount")
            subaccount = ids[0]
        venue = DeriveVenue(client, SETTINGS.derive_api_url, SETTINGS.wallet, subaccount, signer)
        if not await venue.registered():
            pytest.skip(f"{signer.address} is not a session key of WALLET on Derive testnet")
        try:
            access = await venue.access()
            assert access.can_trade, access.detail
            assert access.can_withdraw is False, access.detail
            market = SETTINGS.derive_test_instrument
            price = await venue.get_price(market)
            before = held(await venue.get_positions(), market)
            # A little above the minimum order size (0.1 ETH on ETH-PERP, 0.1 NVDA on NVDA-PERP).
            details = await venue._rpc("public/get_instrument", {"instrument_name": market})
            minimum = float(details["minimum_amount"])
            order = await venue.place_order(market, "perp", "long", 1.05 * minimum * price, 1)
            assert order.size >= minimum
            assert held(await venue.get_positions(), market) == pytest.approx(before + order.size)
            await venue.close_position(market, "perp", "long", order.size)
            assert held(await venue.get_positions(), market) == pytest.approx(before)
        finally:
            await venue.close()
