"""Linking a venue account and trading from calls, through the HTTP API.
The venue itself is faked; agents/tests/test_venues.py covers the real clients."""

from dataclasses import replace

import pytest

from agents.bots import persona_for
from agents.bots.base import Idea
from agents.repo import BotRow
from agents.tests.helpers import API, Signer
from agents.tests.test_engine import NOW, World
from agents.trading import Trader
from agents.venues.base import Access, Venue, VenueError, VenueOrder, opposite
from agents.venues.binance import BinanceVenue
from agents.venues.derive import DeriveVenue

pytestmark = pytest.mark.anyio
API_KEY, API_SECRET = "A" * 64, "S" * 64


class FakeVenue(Venue):
    def __init__(self, name="binance"):
        self.name = name
        self.placed: list[tuple] = []
        self.closed: list[tuple] = []
        self.error: str | None = None
        self.close_error: str | None = None
        self.is_registered = True
        self.allowed = Access(True, False, "Accepted.")

    async def get_price(self, instrument, market="perp"):
        return 2000.0

    async def place_order(self, instrument, market, side, notional_usd, leverage):
        if self.error:
            raise VenueError(self.error)
        self.placed.append((instrument, market, side, notional_usd, leverage))
        return VenueOrder(
            self.name, f"o{len(self.placed)}", instrument, market, side,
            notional_usd / 2000, 2000.0, notional_usd, leverage, NOW,
        )  # fmt: skip

    async def close_position(self, instrument, market, side, size):
        if self.close_error:
            raise VenueError(self.close_error)
        self.closed.append((instrument, market, side, size))
        return VenueOrder(
            self.name, f"c{len(self.closed)}", instrument, market, opposite(side),
            size, 2100.0, size * 2100, 1, NOW,
        )  # fmt: skip

    async def get_positions(self):
        return []

    async def get_balance(self, market="perp"):
        return 1000.0

    async def access(self):
        if self.error:
            raise VenueError(self.error)
        return self.allowed

    async def registered(self):
        return self.is_registered


class Desk:
    """A world with one adopted bot per venue for alice, and the HTTP API on top."""

    def __init__(self, world: World, alice: Signer, mode="ask_first"):
        self.world = world
        self.repo = self.world.repo
        self.trader = self.world.runtime.trader
        self.trader._clock = self.world.clock
        self.alice = alice
        self.venue = FakeVenue("binance")
        self.derive = FakeVenue("derive")
        self.trader._binance = lambda key, secret: self.venue
        self.trader._derive = lambda bot, wallet, subaccount: self.derive
        limits = {"bankroll_usd": 100.0, "max_bet_usd": 20.0, "mode": mode}
        for index, (label, venue) in enumerate([("wanda", "binance"), ("dora", "derive")], 5):
            self.repo.add_bot(
                BotRow(
                    label=label,
                    index=index,
                    display_name=label.title(),
                    persona="train",
                    venue=venue,
                    address=f"0x{index:040x}",
                    owner=alice.address,
                    limits=limits,
                    params={"min_gain_pct": 3.0},
                    born_at=NOW,
                    updated_at=NOW,
                )  # fmt: skip
            )
        self.api = self.world.api()
        self._signed = 0

    def issued(self) -> int:
        """A new signing time for each request, so a repeat is not taken for a replay."""
        import time

        self._signed += 1
        return int(time.time()) - self._signed

    async def link(self, label="wanda"):
        if label == "wanda":
            body = self.alice.link_binance(label, API_KEY, API_SECRET)
            return await self.api.post("/venues/binance", json=body)
        body = self.alice.link_derive(label, self.alice.address, 9, self.issued())
        return await self.api.post("/venues/derive", json=body)

    async def dave_calls(self) -> str:
        await self.world.step("dave")  # ETH perpetual on Binance, 5x, 10 USD
        return self.repo.last_call("dave").id

    async def act(self, call_id, action="follow", amount=None, who=None):
        body = (who or self.alice).action(call_id, action, amount, self.issued())
        response = await self.api.post(f"/calls/{call_id}/{action}", json=body)
        if response.status_code == 200:
            API.check("call-action.post.response", response.json())
        return response

    async def close(self):
        await self.api.aclose()
        await self.world.stop()


@pytest.fixture
async def desk(alice):
    desk = Desk(await World.make(), alice)
    yield desk
    await desk.close()


# ---------------------------------------------------------------- linking


async def test_only_the_owner_links_and_only_the_right_venue(desk, bob):
    response = await desk.api.post(
        "/venues/binance", json=bob.link_binance("wanda", API_KEY, API_SECRET)
    )
    assert (response.status_code, response.json()["error"]["code"]) == (403, "not_owner")
    response = await desk.api.post(
        "/venues/binance", json=desk.alice.link_binance("dave", API_KEY, API_SECRET)
    )
    assert response.status_code == 403  # a house bot has no owner
    response = await desk.api.post(
        "/venues/binance", json=desk.alice.link_binance("nobody", API_KEY, API_SECRET)
    )
    assert response.status_code == 404
    response = await desk.api.post(
        "/venues/derive", json=desk.alice.link_derive("wanda", desk.alice.address, 9)
    )
    assert (response.status_code, response.json()["error"]["code"]) == (409, "venue_mismatch")
    API.check("error", response.json())


async def test_linking_binance_stores_the_key_sealed(desk):
    response = await desk.link()
    body = response.json()
    API.check("venue.post.response", body)
    assert (body["status"], body["can_trade"], body["session_key"]) == ("linked", True, None)
    assert API_SECRET not in response.text and API_KEY not in response.text
    assert not desk.repo.store.one("SELECT * FROM binance_accounts")

    bots = (await desk.api.get("/bots", params={"owner": desk.alice.address})).json()["bots"]
    assert {bot["label"]: bot["linked"] for bot in bots} == {"wanda": True, "dora": False}

    row = desk.repo.link("wanda")
    assert API_KEY not in str(row) and API_SECRET not in str(row)
    assert row["api_key_sealed"] and row["api_secret_sealed"] and row["user"] == desk.alice.address

    # After a restart the venue is rebuilt from the sealed credentials.
    restarted = Trader(desk.world.runtime.settings, desk.repo, desk.world.runtime.client)
    venue = restarted.venue_of(desk.repo.bot("wanda"))
    assert isinstance(venue, BinanceVenue)
    assert (venue._key, venue._secret) == (API_KEY, API_SECRET.encode())
    assert restarted.venue_of(desk.repo.bot("dora")) is None


async def test_a_key_that_binance_rejects_is_not_linked(desk):
    desk.venue.error = "Binance refused: Invalid API-key, IP, or permissions for action"
    body = (await desk.link()).json()
    assert (body["status"], body["can_trade"]) == ("rejected", False)
    assert "Invalid API-key" in body["message"]
    assert desk.repo.link("wanda") is None and not desk.repo.bot("wanda").linked


async def test_derive_link_waits_for_the_session_key_and_refuses_withdraw_rights(desk):
    desk.derive.is_registered = False
    body = (await desk.link("dora")).json()
    API.check("venue.post.response", body)
    assert body["status"] == "pending" and body["session_key"] == desk.repo.bot("dora").address
    assert "trade:orderbook:perp" in body["message"] and not desk.repo.bot("dora").linked

    desk.derive.is_registered = True
    desk.derive.allowed = Access(True, True, "This session key can also withdraw.")
    body = (await desk.link("dora")).json()
    assert (body["status"], body["can_withdraw"]) == ("rejected", True)
    assert not desk.repo.bot("dora").linked

    desk.derive.allowed = Access(True, False, "Session key accepted.")
    body = (await desk.link("dora")).json()
    assert (body["status"], body["can_trade"], body["can_withdraw"]) == ("linked", True, False)
    row = desk.repo.link("dora")
    assert (row["wallet"], row["subaccount_id"]) == (desk.alice.address, 9)
    assert row["api_key_sealed"] is None


# ---------------------------------------------------------------- follow and fade


async def test_follow_places_a_real_order_inside_the_limits(desk):
    await desk.link()
    call_id = await desk.dave_calls()
    body = (await desk.act(call_id, "follow", 12.5)).json()
    assert (body["status"], body["reason"], body["action"]) == ("placed", None, "follow")
    assert desk.venue.placed == [("ETHUSDT", "perp", "long", 62.5, 5.0)]  # 12.5 USD at 5x
    assert body["order"] == {
        "venue": "binance", "venue_order_id": "o1", "instrument": "ETHUSDT", "side": "long",
        "size": 0.03125, "price": 2000.0, "notional_usd": 62.5, "leverage": 5.0,
        "placed_at": "2027-01-15T08:00:00Z",
    }  # fmt: skip
    calls = (await desk.api.get("/calls", params={"bot": "dave"})).json()["calls"]
    assert (calls[0]["follows"], calls[0]["fades"]) == (1, 0)


async def test_fade_takes_the_other_side_and_the_default_amount_is_the_max_bet(desk):
    await desk.link()
    call_id = await desk.dave_calls()
    body = (await desk.act(call_id, "fade")).json()
    assert body["status"] == "placed" and body["order"]["side"] == "short"
    assert desk.venue.placed == [("ETHUSDT", "perp", "short", 100.0, 5.0)]  # 20 USD at 5x
    assert desk.repo.call(call_id).fades == 1


async def test_limits_and_state_reject_with_a_reason(desk, bob):
    call_id = await desk.dave_calls()

    async def reason(*args, **kwargs):
        response = await desk.act(call_id, *args, **kwargs)
        assert response.status_code == 200
        body = response.json()
        assert body["status"] == "rejected" and body["order"] is None
        return body["reason"]

    assert await reason(who=bob) == "Adopt a bot and link your venue account first."
    assert await reason() == "Link your binance account to wanda first."
    await desk.link()
    assert await reason(amount=20.01) == "Above your max bet of 20 USD."

    desk.venue.error = "Binance refused: Margin is insufficient."
    assert await reason(amount=5) == "Binance refused: Margin is insufficient."
    desk.venue.error = None

    assert (await desk.act(call_id, "follow", 15)).json()["status"] == "placed"
    assert await reason(amount=5) == "You already have a trade on this call."
    assert desk.venue.placed == [("ETHUSDT", "perp", "long", 75.0, 5.0)]
    assert desk.repo.call(call_id).follows == 1

    assert (await desk.act("call_999999")).status_code == 404


async def test_the_bankroll_caps_what_is_at_stake(desk):
    await desk.link()
    desk.repo.update_bot(
        "wanda", limits={"bankroll_usd": 30.0, "max_bet_usd": 20.0, "mode": "ask_first"}
    )
    first = await desk.dave_calls()
    assert (await desk.act(first, amount=20)).json()["status"] == "placed"
    desk.world.later(301, ETH=(2040, 5.0))  # dave wins and calls again in the same step
    await desk.world.step("dave")
    second = desk.repo.last_call("dave").id
    assert second != first and desk.venue.closed  # the first order was closed with the call
    assert (await desk.act(second, amount=20)).json()["status"] == "placed"  # 20 freed up
    # A third open call on Binance, by kevin.
    idea = Idea("BTC", "long", 2, 8.0, 5.0, 15.0, ["BTC is far below its high."])
    third = await desk.world.engine._open(
        desk.repo.bot("kevin"), persona_for("knife"), idea, int(desk.world.clock.now)
    )
    body = (await desk.act(third.id, amount=15)).json()
    assert body["status"] == "rejected"
    assert body["reason"] == "That would put 35 USD at stake, above your bankroll of 30 USD."
    assert (await desk.act(third.id, amount=10)).json()["status"] == "placed"


async def test_wrong_venue_closed_calls_and_spot_fades(desk):
    await desk.link()
    await desk.world.step("chad")  # a call on Derive; wanda trades on Binance, dora is not linked
    chad_call = desk.repo.last_call("chad").id
    body = (await desk.act(chad_call)).json()
    assert body["reason"] == "Link your derive account to dora first."

    await desk.world.step("moonmommy")  # a spot buy
    spot_call = desk.repo.last_call("moonmommy").id
    body = (await desk.act(spot_call, "fade", 10)).json()
    assert body["reason"] == "A spot buy cannot be faded: spot cannot be shorted."
    assert (await desk.act(spot_call, "follow", 10)).json()["status"] == "placed"
    assert desk.venue.placed == [("BTCUSDT", "spot", "long", 10.0, 1.0)]

    call_id = await desk.dave_calls()
    desk.world.later(301, ETH=(1900, 5.0))
    await desk.world.step("dave")
    assert desk.repo.call(call_id).status == "stopped"
    assert (await desk.act(call_id)).json()["reason"] == "This call is closed."


async def test_orders_are_closed_when_the_call_ends(desk):
    await desk.link()
    call_id = await desk.dave_calls()
    await desk.act(call_id, "fade", 10)
    assert desk.repo.exposure(desk.alice.address) == 10
    desk.world.later(301, ETH=(2040, 5.0))
    await desk.world.step("dave")  # target hit
    assert desk.venue.closed == [("ETHUSDT", "perp", "short", 0.025)]
    assert desk.repo.open_actions(call_id) == []
    assert desk.repo.exposure(desk.alice.address) == 0
    row = desk.repo.store.one("SELECT close_price, close_order_id, close_error FROM actions")
    assert tuple(row) == (2100.0, "c1", None)


async def test_my_trades_show_each_order_and_what_they_add_up_to(desk, bob):
    from agents.backend.live import LiveBackend

    backend = LiveBackend(desk.world.runtime)
    await desk.link()
    call_id = await desk.dave_calls()
    await desk.act(call_id, "fade", 10)
    await desk.act(call_id, "follow", 10)  # refused: one trade per call

    held = await backend.trades(desk.alice.address)
    API.check("trades.post.response", held.model_dump(mode="json"))
    assert [t.status for t in held.trades] == ["rejected", "open"]
    assert held.trades[0].reason == "You already have a trade on this call."
    assert (held.summary.placed, held.summary.open, held.summary.at_stake_usd) == (1, 1, 10)
    assert held.trades[1].mark_price == 2000 and held.trades[1].pnl_usd == 0
    assert held.curve == []

    desk.world.later(301, ETH=(2040, 5.0))
    await desk.world.step(
        "dave"
    )  # the call ends; the short of 0.025 ETH from 2000 is closed at 2100
    done = await backend.trades(desk.alice.address)
    API.check("trades.post.response", done.model_dump(mode="json"))
    trade = done.trades[1]
    assert (trade.status, trade.side, trade.exit_price) == ("closed", "short", 2100)
    assert (trade.pnl_usd, trade.return_pct) == (-2.5, -25)
    summary = done.summary
    assert (summary.closed, summary.won, summary.lost, summary.win_rate_pct) == (1, 0, 1, 0)
    assert (summary.realized_pnl_usd, summary.at_stake_usd) == (-2.5, 0)
    assert summary.by_action.fade.pnl_usd == -2.5 and summary.by_action.follow.placed == 0
    assert [point.pnl_usd for point in done.curve] == [-2.5]
    assert (await backend.trades(bob.address)).trades == []


async def test_a_failed_close_shows_its_reason_and_no_result(desk):
    from agents.backend.live import LiveBackend

    await desk.link()
    call_id = await desk.dave_calls()
    await desk.act(call_id, "follow", 10)
    desk.venue.close_error = "Binance refused: ReduceOnly Order is rejected."
    desk.world.later(301, ETH=(2040, 5.0))
    await desk.world.step("dave")
    result = await LiveBackend(desk.world.runtime).trades(desk.alice.address)
    trade = result.trades[0]
    assert trade.status == "close_failed" and "ReduceOnly" in trade.reason
    assert trade.pnl_usd is None and result.summary.closed == 0 and result.curve == []


async def test_a_failed_close_is_recorded_for_the_user(desk):
    await desk.link()
    call_id = await desk.dave_calls()
    await desk.act(call_id, "follow", 10)
    desk.venue.close_error = "Binance refused: ReduceOnly Order is rejected."
    desk.world.later(301, ETH=(2040, 5.0))
    await desk.world.step("dave")
    row = desk.repo.store.one("SELECT closed_at, close_error FROM actions")
    assert row["closed_at"] and "ReduceOnly" in row["close_error"]
    assert desk.repo.call(call_id).status == "target_hit"  # the bot's own record is unaffected


# ---------------------------------------------------------------- the owner's own bot


async def test_full_send_trades_the_bots_own_call_without_a_tap(alice):
    desk = Desk(await World.make(), alice, mode="full_send")
    try:
        await desk.link()
        await desk.world.step("wanda")  # her own bot sees ETH up 5% and calls
        call = desk.repo.last_call("wanda")
        assert call.bet_usd == 2.5  # 2.5% of her 100 USD bankroll
        assert desk.venue.placed == [("ETHUSDT", "perp", "long", 7.5, 3.0)]
        row = desk.repo.store.one("SELECT action, status, user, amount_usd FROM actions")
        assert tuple(row) == ("auto", "placed", alice.address, 2.5)
        assert (call.follows, call.fades) == (0, 0)  # her own trade is not a follow

        await desk.world.step("dora")  # full-send too, but not linked: nothing is sent
        assert len(desk.venue.placed) == 1 and desk.derive.placed == []
    finally:
        await desk.close()


async def test_ask_first_waits_for_the_owner(desk):
    await desk.link()
    await desk.world.step("wanda")
    call = desk.repo.last_call("wanda")
    assert call is not None and desk.venue.placed == []
    assert (await desk.act(call.id, "follow", 5)).json()["status"] == "placed"
    assert desk.venue.placed == [("ETHUSDT", "perp", "long", 15.0, 3.0)]


async def test_a_retiring_bot_closes_its_real_orders_and_forgets_the_account(desk):
    await desk.link()
    call_id = await desk.dave_calls()
    await desk.act(call_id, "follow", 10)
    assert desk.repo.open_actions_of("wanda") and desk.repo.link("wanda") is not None
    # The desk put wanda straight into the database: give her the ENS name a real
    # adoption would have registered, so that there is something to retire.
    fleet, wanda = desk.world.runtime.fleet, desk.repo.bot("wanda")
    await desk.world.ens.spawn(fleet._spawn_request(wanda, persona_for("train")))

    response = await desk.api.post("/admin/bots/wanda/retire", json={"by": "its owner"})
    body = response.json()
    assert response.status_code == 200 and body["epitaph"].startswith("Retired by its owner. ")
    assert (body["orders_closed"], body["orders_failed"]) == (1, 0)
    assert desk.venue.closed == [("ETHUSDT", "perp", "long", 0.025)]
    assert desk.repo.open_actions_of("wanda") == [] and desk.repo.link("wanda") is None
    assert desk.repo.bot("wanda").status == "dead" and not desk.repo.bot("wanda").linked
    assert desk.repo.call(call_id).status == "open"  # Dave's call is his own business
    assert desk.repo.exposure(desk.alice.address) == 0


async def test_remember_recheck_reuse_and_forget_binance(desk, bob):
    async def manage(op, bot="wanda", signer=None, key="", secret=""):
        signer = signer or desk.alice
        fields = {"operation": op, "bot": bot, "apiKey": key}
        proof = signer.auth("BinanceAccount", fields, desk.issued())
        return await desk.api.post(
            "/venues/binance/account",
            json={
                "user": signer.address,
                "auth": proof,
                "operation": op,
                "bot": bot,
                "api_key": key,
                "api_secret": secret,
            },
        )

    assert (await manage("use remembered account")).status_code == 404
    assert (await manage("connect and remember", key=API_KEY, secret=API_SECRET)).json()[
        "connected"
    ]
    row = desk.repo.store.one("SELECT * FROM binance_accounts")
    assert API_KEY not in str(tuple(row)) and API_SECRET not in str(tuple(row))
    assert (await manage("remember linked account", signer=bob)).status_code == 403
    assert (await manage("forget remembered account", signer=bob)).status_code == 200
    assert (await manage("check connection")).json()["connected"]
    desk.repo.add_bot(
        replace(
            desk.repo.bot("wanda"), label="nextbot", index=77, address=f"0x{77:040x}", linked=False
        )
    )
    desk.venue.error = "Demo key expired"
    denied = (await manage("use remembered account", "nextbot")).json()
    assert not denied["connected"] and "expired" in denied["message"]
    assert not desk.repo.bot("nextbot").linked
    desk.venue.error = None
    assert (await manage("use remembered account", "nextbot")).json()["connected"]
    assert (await manage("forget remembered account")).status_code == 200
    assert not desk.repo.store.one("SELECT * FROM binance_accounts")
    assert desk.repo.link("wanda") and desk.repo.bot("wanda").linked
    assert (await manage("remember linked account")).json()["connected"]
    assert desk.repo.store.one("SELECT * FROM binance_accounts")


async def test_remember_requires_explicit_signature_and_valid_key(desk):
    body = desk.alice.link_binance("wanda", API_KEY, API_SECRET)
    body["operation"] = "connect and remember"
    res = await desk.api.post("/venues/binance/account", json=body)
    assert res.status_code == 401
    fields = {"bot": "wanda", "operation": body["operation"], "apiKey": API_KEY}
    body["auth"] = desk.alice.auth("BinanceAccount", fields, desk.issued())
    desk.venue.error = "Spot account check failed"
    result = await desk.api.post("/venues/binance/account", json=body)
    assert result.status_code == 200 and not result.json()["connected"]
    assert not desk.repo.link("wanda")
    assert not desk.repo.store.one("SELECT * FROM binance_accounts")


async def test_close_uses_the_account_where_the_order_opened(desk, monkeypatch):
    anchor = object.__new__(DeriveVenue)
    selected = FakeVenue("derive")
    accounts = []

    def choose(account):
        accounts.append(account)
        return selected

    monkeypatch.setattr(anchor, "for_subaccount", choose)
    monkeypatch.setattr(desk.trader, "venue_of", lambda bot: anchor)
    desk.repo.add_action(
        NOW,
        "call-1",
        "follow",
        desk.alice.address,
        bot="dora",
        status="placed",
        venue="derive",
        instrument="ETH-PERP",
        market="perp",
        side="long",
        size=0.2,
        subaccount_id=23,
    )
    action = desk.repo.open_actions_of("dora")[0]
    assert await desk.trader._close_action(action, "test")
    assert accounts == [23]
    assert selected.closed == [("ETH-PERP", "perp", "long", 0.2)]


async def test_relink_preserves_legacy_open_order_subaccount(desk):
    assert (await desk.link("dora")).json()["status"] == "linked"
    desk.repo.add_action(
        NOW,
        "call-1",
        "follow",
        desk.alice.address,
        bot="dora",
        status="placed",
        venue="derive",
        instrument="ETH-PERP",
        market="perp",
        side="long",
        size=0.2,
    )
    result = await desk.trader.link_derive("dora", desk.alice.address, desk.alice.address, 10)
    assert result.status == "linked"
    assert desk.repo.open_actions_of("dora")[0]["subaccount_id"] == 9
