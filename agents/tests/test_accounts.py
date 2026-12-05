"""A wallet's own venue account (follow and fade without a bot) and backing a bot."""

import pytest

from agents.api.errors import ApiError
from agents.tests.test_trading import API_KEY, API_SECRET, FakeVenue, desk  # noqa: F401
from agents.venues.base import Access

pytestmark = pytest.mark.anyio


@pytest.fixture
def broker(desk):  # noqa: F811
    """The venues a wallet's own account trades on."""
    venues = {"binance": FakeVenue("binance"), "derive": FakeVenue("derive")}
    desk.trader._binance = lambda key, secret: venues["binance"]
    desk.trader._broker_derive = lambda wallet, subaccount: venues["derive"]
    return venues


async def link(desk, user, bankroll=50.0, max_bet=10.0):  # noqa: F811
    return await desk.trader.link_account_binance(user, API_KEY, API_SECRET, bankroll, max_bet)


async def test_a_wallet_without_a_bot_follows_on_its_own_account(desk, bob, broker):  # noqa: F811
    assert await link(desk, bob.address) == ("linked", "Accepted.")
    row = desk.repo.account(bob.address, "binance")
    assert API_KEY not in str(row) and API_SECRET not in str(row)

    call_id = await desk.dave_calls()
    body = (await desk.act(call_id, "follow", 20, who=bob)).json()
    assert body["reason"] == "Above your max bet of 10 USD."
    body = (await desk.act(call_id, "fade", 10, who=bob)).json()
    assert body["status"] == "placed"
    assert broker["binance"].placed == [("ETHUSDT", "perp", "short", 50.0, 5.0)]
    assert desk.repo.call(call_id).fades == 1

    # The order closes with the call, on the wallet's account.
    desk.world.later(301, ETH=(2040, 5.0))
    await desk.world.step("dave")
    assert broker["binance"].closed == [("ETHUSDT", "perp", "short", 50.0 / 2000)]
    assert not desk.repo.open_account_actions(bob.address, "binance")


async def test_the_other_venue_needs_its_own_account(desk, bob, broker):  # noqa: F811
    await link(desk, bob.address)
    await desk.world.step("chad")  # a call on Derive
    body = (await desk.act(desk.repo.last_call("chad").id, who=bob)).json()
    assert body["reason"] == "This call is on derive: link a derive account too."

    broker["derive"].is_registered = False
    status, message = await desk.trader.link_account_derive(bob.address, bob.address, 7, 50, 10)
    assert status == "pending" and desk.trader.broker_address() in message
    broker["derive"].is_registered = True
    broker["derive"].allowed = Access(True, True, "This session key can also withdraw.")
    status, _ = await desk.trader.link_account_derive(bob.address, bob.address, 7, 50, 10)
    assert status == "rejected" and desk.repo.account(bob.address, "derive") is None
    broker["derive"].allowed = Access(True, False, "Session key accepted.")
    status, _ = await desk.trader.link_account_derive(bob.address, bob.address, 7, 50, 10)
    assert status == "linked"


async def test_the_broker_key_is_not_a_bot_key(desk):  # noqa: F811
    address = desk.trader.broker_address()
    assert address and all(bot.address != address for bot in desk.repo.bots())


async def test_backing_mirrors_each_new_call(desk, bob, broker):  # noqa: F811
    with pytest.raises(ApiError) as refused:
        desk.trader.back(bob.address, "dave", 5)
    assert refused.value.code == "not_linked"
    await link(desk, bob.address)
    with pytest.raises(ApiError):
        desk.trader.back(bob.address, "dave", 11)  # above the max bet
    with pytest.raises(ApiError):
        desk.trader.back(bob.address, "nobody", 5)
    desk.trader.back(bob.address, "dave", 5)
    assert [b["bot"] for b in desk.repo.backings_of(bob.address)] == ["dave"]

    call_id = await desk.dave_calls()
    assert broker["binance"].placed == [("ETHUSDT", "perp", "long", 25.0, 5.0)]
    trade = desk.repo.actions_of_user(bob.address)[0]
    assert (trade["action"], trade["status"], trade["call_id"]) == ("back", "placed", call_id)
    assert trade["bot"] is None and trade["amount_usd"] == 5

    # Backing is not a follow: the public counters do not move, and a tap is refused.
    assert desk.repo.call(call_id).follows == 0
    body = (await desk.act(call_id, "follow", 5, who=bob)).json()
    assert body["reason"] == "You already have a trade on this call."

    desk.trader.unback(bob.address, "dave")
    desk.world.later(301, ETH=(2040, 5.0))
    await desk.world.step("dave")  # the call ends, dave calls again, nobody mirrors it
    assert len(broker["binance"].closed) == 1 and len(broker["binance"].placed) == 1


async def test_a_backing_over_the_bankroll_is_recorded_as_refused(desk, bob, broker):  # noqa: F811
    await link(desk, bob.address, bankroll=10.0, max_bet=10.0)
    desk.trader.back(bob.address, "dave", 10)
    first = await desk.dave_calls()
    desk.repo.save_backing(bob.address, "kevin", 10, 0)
    from agents.bots import persona_for
    from agents.bots.base import Idea

    idea = Idea("BTC", "long", 2, 8.0, 5.0, 15.0, ["BTC is far below its high."])
    kevin = desk.repo.bot("kevin")
    call = await desk.world.engine._open(kevin, persona_for("knife"), idea, 0)
    await desk.trader.on_call(kevin, call)
    newest = desk.repo.actions_of_user(bob.address)[0]
    assert newest["call_id"] != first and newest["status"] == "rejected"
    assert "above your bankroll of 10 USD" in newest["reason"]


async def test_alice_backs_with_her_linked_bot_and_not_her_own_bot(desk, broker):  # noqa: F811
    alice = desk.alice.address
    with pytest.raises(ApiError) as refused:
        desk.trader.back(alice, "wanda", 5)
    assert refused.value.code == "own_bot"
    with pytest.raises(ApiError) as refused:
        desk.trader.back(alice, "dave", 5)  # wanda is not linked yet
    assert refused.value.code == "not_linked"
    await desk.link()
    desk.trader.back(alice, "dave", 5)
    await desk.dave_calls()
    assert broker["binance"].placed == [("ETHUSDT", "perp", "long", 25.0, 5.0)]
    assert desk.repo.actions_of_user(alice)[0]["bot"] == "wanda"


async def test_an_account_with_open_orders_is_not_forgotten(desk, bob, broker):  # noqa: F811
    await link(desk, bob.address)
    call_id = await desk.dave_calls()
    await desk.act(call_id, "follow", 5, who=bob)
    with pytest.raises(ApiError) as refused:
        await desk.trader.forget_account(bob.address, "binance")
    assert refused.value.code == "open_orders"
    desk.world.later(301, ETH=(2040, 5.0))
    await desk.world.step("dave")
    await desk.trader.forget_account(bob.address, "binance")
    assert desk.repo.accounts(bob.address) == []


async def test_the_account_answer_matches_the_contract(desk, bob, broker):  # noqa: F811
    import json

    from agents.api.devices import account_state
    from agents.tests.helpers import API

    await link(desk, bob.address)
    desk.trader.back(bob.address, "dave", 5)
    body = json.loads(account_state(desk.trader, bob.address, "linked", "Accepted.").body)
    API.check("account.post.response", body)
    assert body["accounts"][0]["venue"] == "binance" and body["backings"][0]["bot"] == "dave"
    assert API_KEY not in str(body) and API_SECRET not in str(body)
