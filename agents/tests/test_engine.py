"""The bot loop end to end with a hand-made market and a fake model: rules decide,
the LLM words it, calls are tracked to their exit, and the API serves the result."""

import asyncio
import time
from datetime import UTC, datetime

import httpx2 as httpx
import pytest

from agents.app import create_app
from agents.config import Settings
from agents.data.types import Bar, Post, SourceError
from agents.engine import VOICE_ATTEMPTS, numbers_ok
from agents.runtime import Runtime
from agents.tests.helpers import API, TEST_MNEMONIC
from agents.tests.market_helpers import history, put

pytestmark = pytest.mark.anyio
NOW = 1_800_000_000
POST = Post("news", "Ethereum rallies", "https://news.example/eth", "news.example",
            datetime(2027, 1, 15, 7, 0, tzinfo=UTC))  # fmt: skip


class Clock:
    def __init__(self):
        self.now = float(NOW)

    def __call__(self):
        return self.now


class Charts:
    fail = False

    async def hourly(self, venue, market, asset):
        if self.fail:
            raise SourceError("no candles")
        return [Bar(t=NOW - 3600 * i, o=1, h=2, l=0.5, c=1.5, v=10.0) for i in range(48, 0, -1)]


class Posts:
    post: Post | None = POST

    async def find(self, asset):
        return self.post


class Model:
    """Stands in for the LLM. `call` and `receipt` are the texts it returns."""

    def __init__(self):
        self.call = "ETH is pumping, bro. Long at 2000 with 3x and zero shame."
        self.receipt = "ETH leads the list on double volume, though it sits below its high."
        self.reaction = "Bold call. I will be watching from a safe distance."
        self.chat = "Ask me again after this candle closes, I am busy being wrong."
        self.prompts = []

    async def __call__(self, model, provider, messages, max_tokens, temperature):
        self.prompts.append(messages)
        system = messages[0]["content"]
        if "Pitch your new trade idea" in system:
            text = self.call
        elif "pitched a trade" in system:
            text = self.reaction
        elif "A user wrote" in system:
            text = self.chat
        else:
            text = self.receipt
        return text, 150, 40


class World:
    def __init__(self, ens=None, **overrides):
        self.clock = Clock()
        self.model = Model()
        defaults = {
            "database_path": ":memory:", "bot_mnemonic": TEST_MNEMONIC, "hf_token": "hf_test",
            "hf_price_input_per_m": 0.02, "hf_price_output_per_m": 0.04,
            "watch_assets": "BTC,ETH", "ens_mock": True, "retired_personas": "", "public_base_url": "http://test",
            # Bots do not answer each other unless a test asks for it.
            "max_reactions_per_idea": 0,
        }  # fmt: skip
        settings = Settings(_env_file=None, **{**defaults, **overrides})
        self.runtime = Runtime(settings, ens=ens)
        # A2A calls between bots go to this app in-process instead of the network.
        self.app = create_app(settings, runtime=self.runtime)
        self.runtime.den._client = httpx.AsyncClient(transport=httpx.ASGITransport(app=self.app))
        self.engine = self.runtime.engine
        self.engine._clock = self.clock
        self.engine.charts = Charts()
        self.engine.posts = Posts()
        self.runtime.llm._complete = self.model
        self.runtime.llm._clock = self.clock
        self.runtime.fleet._clock = self.clock
        self.runtime.den._clock = self.clock
        self.repo = self.runtime.repo
        self.ens = self.runtime.ens
        self.prices(BTC=(50000, 1.0), ETH=(2000, 5.0))
        history(self.runtime.market, "BTC", 60000)
        history(self.runtime.market, "ETH", 2500)

    @classmethod
    async def make(cls, ens=None, **overrides) -> "World":
        """A world whose house bots are registered in the (fake) ENS."""
        world = cls(ens=ens, **overrides)
        assert await world.runtime.fleet.sync()
        return world

    async def stop(self):
        await self.runtime.den.idle()
        await self.runtime.den._client.aclose()
        await self.runtime.stop()

    def api(self) -> httpx.AsyncClient:
        return httpx.AsyncClient(
            transport=httpx.ASGITransport(app=self.app), base_url="http://test"
        )

    def prices(self, **assets):
        for asset, (price, change) in assets.items():
            put(self.runtime.market, int(self.clock.now), asset, price, change)

    def later(self, seconds, **assets):
        self.clock.now += seconds
        current = {
            asset: (self.runtime.market.reference(asset).price,
                    self.runtime.market.reference(asset).change_24h_pct)
            for asset in ("BTC", "ETH")
        }  # fmt: skip
        self.prices(**{**current, **assets})

    async def step(self, label):
        await self.engine.step_bot(self.repo.bot(label), int(self.clock.now))

    def llm_purposes(self):
        return [r["purpose"] for r in self.repo.store.query("SELECT purpose FROM llm_calls")]


@pytest.fixture
async def world():
    world = await World.make()
    yield world
    await world.stop()


def test_numbers_must_come_from_the_facts():
    facts = "LONG ETH (perp), 3x leverage, entry 2000, target 2080. ETH is up 5.0% in 24h."
    assert numbers_ok("Long at 2000.0, 3x, up 5% in 24h.", facts)
    assert numbers_ok("No numbers at all, bro.", facts)
    assert not numbers_ok("This goes to 10000.", facts)
    assert not numbers_ok("Up 50% today!", facts)


async def test_house_bots_are_created_once_from_the_mnemonic(world):
    bots = world.repo.bots()
    assert [(b.label, b.index, b.persona, b.venue) for b in bots] == [
        ("chad", 0, "train", "derive"),
        ("kevin", 1, "knife", "binance"),
        ("tina", 2, "ath", "derive"),
        ("moonmommy", 3, "moon", "binance"),
        ("dave", 4, "martingale", "binance"),
    ]
    assert bots[0].address == "0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266"
    assert bots[1].address == "0x70997970C51812dc3A010C7d01b50e0d17dc79C8"
    assert all(b.owner is None and b.status == "alive" for b in bots)
    assert await world.runtime.fleet.sync() and len(world.repo.bots()) == 5


async def test_without_a_mnemonic_no_bots_run():
    runtime = Runtime(Settings(_env_file=None, database_path=":memory:", ens_mock=True))
    assert not await runtime.fleet.sync()
    await runtime.engine.step()
    assert runtime.repo.bots() == []
    await runtime.stop()


async def test_a_call_gets_its_sentence_and_receipts_from_two_llm_requests(world):
    await world.step("chad")
    (call,) = world.repo.open_calls("chad")
    assert (call.id, call.asset, call.side, call.venue, call.instrument) == (
        "call_000001", "ETH", "long", "derive", "ETH-PERP",
    )  # fmt: skip
    assert (call.entry, call.target, call.stop, call.bet_usd) == (2000.0, 2080.0, 1960.0, 25.0)
    assert call.sentence == world.model.call and call.announced
    receipts = call.receipts
    assert receipts["summary"] == world.model.receipt
    assert receipts["source"]["url"] == "https://news.example/eth"
    assert receipts["research"][0].startswith("ETH is up 5.0% in 24h")
    assert len(receipts["chart"]["candles"]) == 48
    assert world.llm_purposes() == ["call", "receipt"]

    # The model was given the trade and the facts, not asked to decide anything.
    system, user = world.model.prompts[0]
    assert "Choo-Choo Chad" in system["content"] and "guarantee" in system["content"]
    assert user["content"].startswith(
        "Your proposal: buy ETH (with 3x leverage) at 2000. Suggested bet: 25 USD.\n"
        "Facts: ETH is up 5.0%"
    )
    assert world.model.prompts[1][1]["content"].startswith("Idea: long ETH.\nFacts: ETH is up")

    # The pitch is in the den, stored once.
    (pitch,), _ = world.repo.den_page(None, call.id, 10, None)
    assert (pitch.kind, pitch.author_label, pitch.text) == ("pitch", "chad", call.sentence)

    # One position at a time for Chad, and no second LLM bill for watching.
    world.later(30)
    await world.step("chad")
    assert len(world.repo.calls_of("chad")) == 1 and len(world.llm_purposes()) == 2


@pytest.mark.parametrize(
    "said",
    [
        "ETH to 9000 by Friday, bro.",  # a number that is not in the facts
        "Guaranteed gains on ETH, bro, trust me.",  # a promise
        "Sorry bro, this ETH long is probably the top again.",  # an apology for the trade
        "I just bought ETH at 2000 with 3x, bro, all aboard.",  # a report, not a proposal
        "Buy ETH at 2000, bro, and short the bears while you are at it.",  # both sides
        None,  # the model returned nothing
    ],
)
async def test_bad_model_output_is_replaced_by_the_scripted_line(world, said):
    world.model.call = said
    world.model.receipt = "It will reach 3500 soon."
    await world.step("chad")
    (call,) = world.repo.open_calls("chad")
    assert "ong at 2000" in call.sentence and "3x" in call.sentence and call.sentence != said
    assert call.receipts["summary"] == call.receipts["research"][0]
    # A line that breaks a wording rule is asked for again, VOICE_ATTEMPTS times in all; when the
    # model returns nothing it is off or failing, and is left alone.
    assert world.llm_purposes().count("call") == (VOICE_ATTEMPTS if said else 1)


async def test_without_a_post_the_source_is_empty_and_the_call_still_goes_out(world):
    world.engine.posts.post = None
    await world.step("chad")
    (call,) = world.repo.open_calls("chad")
    assert call.receipts["source"] is None and call.announced


async def test_no_chart_postpones_the_idea(world):
    world.engine.charts.fail = True
    await world.step("chad")
    assert world.repo.calls_of("chad") == [] and world.llm_purposes() == []
    world.engine.charts.fail = False
    await world.step("chad")
    assert len(world.repo.calls_of("chad")) == 1


async def test_stale_prices_are_not_traded(world):
    world.clock.now += 600  # the watcher has delivered nothing for ten minutes
    await world.step("chad")
    assert world.repo.calls_of("chad") == []


async def test_a_call_closes_at_its_target_and_the_bot_can_call_again(world):
    await world.step("chad")
    world.later(60, ETH=(2079, 5.0))
    await world.step("chad")
    assert world.repo.open_calls("chad")  # 2079 is not there yet

    world.later(60, ETH=(2085, 9.0))
    await world.step("chad")
    (call,) = world.repo.calls_of("chad")
    assert (call.status, call.exit_price, call.closed_at) == ("target_hit", 2085.0, NOW + 120)
    assert call.pnl_usd == pytest.approx(25 * 3 * 85 / 2000)
    assert call.return_pct == pytest.approx(12.75)
    assert world.repo.realized("chad") == pytest.approx(3.1875)
    assert world.repo.equity_curve("chad")[-1] == (NOW + 120, pytest.approx(1003.1875))

    world.later(60)
    await world.step("chad")
    assert len(world.repo.calls_of("chad")) == 1  # cooling down for 90 minutes
    world.later(90 * 60)
    await world.step("chad")
    assert len(world.repo.calls_of("chad")) == 2


async def test_a_short_stops_out_above_its_entry(world):
    world.prices(BTC=(60500, 4.0))
    await world.step("tina")
    (call,) = world.repo.open_calls("tina")
    assert (call.side, call.entry, call.target, call.stop) == ("short", 60500.0, 58685.0, 61407.5)
    world.later(60, BTC=(61500, 6.0))
    await world.step("tina")
    (call,) = world.repo.calls_of("tina")
    assert call.status == "stopped"
    assert call.pnl_usd == pytest.approx(-10 * 2 * 1000 / 60500, abs=1e-3)


async def test_dave_doubles_his_real_bets_after_losses(world):
    bets = []
    for _ in range(3):
        await world.step("dave")
        (call,) = world.repo.open_calls("dave")
        bets.append(call.bet_usd)
        world.later(301, ETH=(call.entry * 0.98, 5.0))  # 2% down: through his 1.5% stop
        await world.step("dave")  # closes; the cooldown since the call was made has passed
        assert world.repo.call(call.id).status == "stopped"
    assert bets == [10.0, 20.0, 40.0]
    assert world.repo.bot("dave").state == {"losses_in_a_row": 3}
    assert world.repo.realized("dave") == pytest.approx(-(10 + 20 + 40) * 5 * 0.02)


async def test_a_position_cannot_lose_more_than_its_bet(world):
    await world.step("dave")
    world.later(60, ETH=(1000, -50.0))  # a 50% gap at 5x would be 250% of the bet
    await world.step("dave")
    (call,) = world.repo.calls_of("dave")
    assert (call.status, call.pnl_usd, call.return_pct) == ("stopped", -10.0, -100.0)


async def test_old_calls_close_for_age_except_moon_mommys(world):
    await world.step("chad")
    await world.step("moonmommy")
    world.later(48 * 3600 + 1)
    await world.step("chad")
    (first, *_) = world.repo.calls_of("chad")
    assert first.status == "closed" and first.pnl_usd == 0
    await world.step("moonmommy")
    mommy = world.repo.calls_of("moonmommy")
    assert all(call.status == "open" for call in mommy) and len(mommy) == 2  # she bought again
    assert [call.asset for call in mommy] == ["BTC", "ETH"]
    assert mommy[0].market == "spot" and mommy[0].instrument == "BTCUSDT"


async def test_over_the_hourly_cap_ideas_are_stored_but_not_announced():
    world = await World.make(max_ideas_per_bot_hour=1)
    world.model.call = "I am due. This is the one, and if not, the next one is."
    try:
        for _ in range(3):
            await world.step("dave")
            (call,) = world.repo.open_calls("dave")
            world.later(301, ETH=(call.entry * 1.02, 5.0))
            await world.step("dave")
        # Each round closed one call with a win and opened the next one in the same step.
        calls = world.repo.calls_of("dave")
        assert [call.announced for call in calls] == [True, False, False, False]
        assert [call.status for call in calls] == ["target_hit"] * 3 + ["open"]
        assert world.llm_purposes() == ["call", "receipt"]  # nothing spent on the quiet ones
        quiet = [call.sentence for call in calls[1:]]
        assert all("10 USD" in line and "ETH" in line for line in quiet)
        assert len(set(quiet)) == 3  # the fixed line is worded differently each time
        assert calls[1].receipts["source"] is None
        page, _ = world.repo.calls_page("dave", None, 10, None)
        assert [call.id for call in page] == [calls[0].id]
        assert len(world.repo.den_page("dave", None, 10, None)[0]) == 1
        # The quiet calls still count for his record.
        assert world.repo.realized("dave") == pytest.approx(3 * 10 * 5 * 0.02)

        world.later(3600, ETH=(calls[3].entry * 1.02, 5.0))
        await world.step("dave")
        assert world.repo.last_call("dave").announced  # a new hour
        assert len(world.repo.calls_of("dave")) == 5
    finally:
        await world.stop()


async def test_an_owners_max_bet_limits_the_bot(world):
    limits = {"bankroll_usd": 200.0, "max_bet_usd": 2.0, "mode": "ask_first"}
    world.repo.update_bot("chad", limits=limits, owner="0x" + "ab" * 20)
    await world.step("chad")
    (call,) = world.repo.open_calls("chad")
    assert call.bet_usd == 2.0  # 2.5% of 200 would be 5


async def test_one_broken_bot_does_not_stop_the_others(world, monkeypatch):
    async def boom(asset):
        raise RuntimeError("feed exploded")

    world.repo.update_bot("chad", params={"min_gain_pct": "lots"})  # look() will raise
    world.engine.posts.find = boom  # and the post search is down too
    await world.engine.step()
    assert world.repo.calls_of("chad") == []
    assert len(world.repo.calls_of("dave")) == 1
    assert world.repo.calls_of("dave")[0].receipts["source"] is None


async def test_the_api_serves_what_the_bots_did(world):
    await world.engine.step()
    world.later(60, ETH=(2040, 6.0))
    async with world.api() as api:
        bots = (await api.get("/bots")).json()
        API.check("bots.get.response", bots)
        by_label = {bot["label"]: bot for bot in bots["bots"]}
        assert list(by_label) == ["chad", "kevin", "tina", "moonmommy", "dave"]
        chad = by_label["chad"]
        assert chad["name"] == "chad.degenbots.eth" and chad["owner"] is None
        assert chad["position"]["call_id"] == chad["last_call_id"] == "call_000001"
        assert chad["position"]["mark_price"] == 2040 and chad["position"]["size"] == 0.0375
        assert chad["pnl"] == {
            "realized_usd": 0.0, "unrealized_usd": 1.5, "total_usd": 1.5, "return_pct": 0.15,
        }  # fmt: skip
        assert chad["mood"] == "hyped" and by_label["kevin"]["mood"] == "nervous"
        assert by_label["kevin"]["position"] is None

        calls = (await api.get("/calls")).json()
        API.check("calls.get.response", calls)
        assert {call["bot"] for call in calls["calls"]} == {"chad", "moonmommy", "dave"}
        assert calls["calls"][0]["receipts"]["source"]["published_at"] == "2027-01-15T07:00:00Z"
        page = (await api.get("/calls", params={"limit": 2})).json()
        assert len(page["calls"]) == 2 and page["next_cursor"]
        rest = (await api.get("/calls", params={"cursor": page["next_cursor"]})).json()
        assert len(rest["calls"]) == 1 and rest["next_cursor"] is None
        assert (await api.get("/calls", params={"bot": "dave", "status": "open"})).json()["calls"]
        assert (await api.get("/calls", params={"cursor": "junk"})).status_code == 422

        den = (await api.get("/den")).json()
        API.check("den.get.response", den)
        assert [m["kind"] for m in den["messages"]] == ["pitch"] * 3
        assert len((await api.get("/den", params={"bot": "chad"})).json()["messages"]) == 1

        card = await api.get("/a2a/chad/.well-known/agent-card.json")
        assert card.status_code == 200 and card.json()["name"] == "Choo-Choo Chad"


async def test_admin_costs_reports_llm_usage_per_bot(world):
    now = int(time.time())  # the endpoint reports by the real calendar day
    world.repo.log_llm(now, "chad", "call", "m", 1000, 200, 0.0005, True)
    world.repo.log_llm(now, "chad", "receipt", "m", 500, 100, 0.0002, True)
    world.repo.log_llm(now, "dave", "call", "m", 0, 0, 0.0, False)
    async with world.api() as api:
        body = (await api.get("/admin/costs")).json()
        assert body["llm_enabled"] and body["model"].startswith("meta-llama/")
        today = body["today"]
        assert (today["requests"], today["failed"]) == (3, 1)
        assert (today["input_tokens"], today["output_tokens"]) == (1500, 300)
        assert today["cost_usd"] == 0.0007
        assert today["per_bot"][0] == {
            "bot": "chad", "requests": 2, "failed": 0, "input_tokens": 1500,
            "output_tokens": 300, "cost_usd": 0.0007,
        }  # fmt: skip
        assert body["month"]["requests"] >= 3
        assert body["budget"] == {
            "daily_usd": 1.0, "spent_today_usd": 0.0007, "over_budget": False, "warning": None,
        }  # fmt: skip

        world.repo.log_llm(now, "tina", "call", "m", 10, 10, 1.25, True)
        budget = (await api.get("/admin/costs")).json()["budget"]
        assert budget["over_budget"] and "has passed DAILY_LLM_BUDGET_USD" in budget["warning"]


async def test_admin_needs_the_token_when_one_is_set():
    world = await World.make(admin_token="s3cret")
    try:
        async with world.api() as api:
            denied = await api.get("/admin/costs")
            assert (denied.status_code, denied.json()["error"]["code"]) == (401, "unauthorized")
            wrong = await api.get("/admin/costs", headers={"Authorization": "Bearer nope"})
            assert wrong.status_code == 401
            ok = await api.get("/admin/costs", headers={"Authorization": "Bearer s3cret"})
            assert ok.status_code == 200
    finally:
        await world.stop()


async def test_admin_is_local_only_without_a_token(world):
    transport = httpx.ASGITransport(app=world.app, client=("203.0.113.7", 4000))
    async with httpx.AsyncClient(transport=transport, base_url="http://test") as api:
        response = await api.get("/admin/costs")
        assert (response.status_code, response.json()["error"]["code"]) == (403, "forbidden")


async def test_health_fails_when_a_background_task_has_died(world):
    async def crash():
        raise RuntimeError("boom")

    async with world.api() as api:
        assert (await api.get("/health")).status_code == 200
        world.runtime._spawn("bots", crash())
        await asyncio.sleep(0)
        await asyncio.sleep(0)
        response = await api.get("/health")
        assert response.status_code == 503
        assert response.json()["status"] == "degraded" and response.json()["tasks"] == {
            "bots": False
        }


async def test_the_call_prompt_asks_for_a_proposal(world):
    await world.step("chad")
    system, user = (m["content"] for m in world.model.prompts[0])
    assert "Pitch your new trade idea" in system and "never say that you bought" in system
    assert user.startswith("Your proposal: buy ETH (with 3x leverage) at 2000. Suggested bet:")
    assert "tell them to buy ETH" in system and "their trade to take" in system


async def test_the_operator_retires_a_house_bot_by_hand(world):
    world.runtime.evolution._clock = world.clock
    await world.step("chad")  # an open call, which retirement closes
    async with world.api() as api:
        response = await api.post("/admin/bots/chad/retire")
        assert response.status_code == 200
        body = response.json()
        assert body["name"] == "chad.graveyard.degenbots.eth"
        assert body["epitaph"].startswith("Retired by the house. ")
        assert (body["orders_closed"], body["orders_failed"]) == (0, 0)
        assert (await api.post("/admin/bots/chad/retire")).status_code == 404  # already dead
        assert (await api.post("/admin/bots/nobody/retire")).status_code == 404
        labels = [bot["label"] for bot in (await api.get("/bots")).json()["bots"]]
        graves = (await api.get("/leaderboard")).json()["graveyard"]
    assert "chad" not in labels and [grave["label"] for grave in graves] == ["chad"]
    assert world.repo.open_calls("chad") == []
    assert "chad" not in await world.runtime.fleet.directory(fresh=True)


async def test_retiring_by_hand_changes_nothing_when_ens_is_down(world):
    world.ens.down = True
    async with world.api() as api:
        response = await api.post("/admin/bots/chad/retire")
    assert (response.status_code, response.json()["error"]["code"]) == (503, "not_ready")
    assert world.repo.bot("chad").status == "alive"


async def test_the_retire_endpoint_is_for_the_operator_only():
    world = await World.make(admin_token="s3cret")
    try:
        async with world.api() as api:
            assert (await api.post("/admin/bots/chad/retire")).status_code == 401
        assert world.repo.bot("chad").status == "alive"
    finally:
        await world.stop()
