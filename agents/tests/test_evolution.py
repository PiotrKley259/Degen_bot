"""Scoring, the leaderboard, and the job that retires the worst bot and breeds the best."""

import random

import pytest

from agents import scoring
from agents.bots import persona_for
from agents.ens.client import EnsError
from agents.keys import bot_address
from agents.repo import CallRow
from agents.tests.helpers import API, TEST_MNEMONIC
from agents.tests.test_engine import NOW, World

pytestmark = pytest.mark.anyio
DAY = 86400


@pytest.fixture
async def world():
    world = await World.make()
    world.runtime.evolution._clock = world.clock
    world.runtime.evolution._rng = random.Random(7)
    yield world
    await world.stop()


def trade(world, label, pnl_usd, at):
    """A closed call with this profit, booked straight into the bot's history."""
    bot = world.repo.bot(label)
    call = world.repo.add_call(
        CallRow(
            id="",
            bot=label,
            created_at=at - 60,
            status="open",
            venue=bot.venue,
            market="perp",
            asset="ETH",
            instrument="ETHUSDT",
            side="long",
            leverage=2.0,
            entry=2000.0,
            target=2100.0,
            stop=1900.0,
            bet_usd=100.0,
            sentence="x",
            receipts={},
            announced=True,
        )  # fmt: skip
    )
    status = "target_hit" if pnl_usd > 0 else "stopped"
    world.repo.close_call(call.id, status, 2000.0, pnl_usd, pnl_usd, at)
    world.repo.add_equity(label, at, 1000 + world.repo.realized(label))
    return call


def history(world):
    """Chad wins steadily, Kevin wins with a dip, Dave loses, Tina traded once."""
    for i, pnl in enumerate([20, 10, 30]):
        trade(world, "chad", pnl, NOW + 1000 * (i + 1))
    for i, pnl in enumerate([40, -30, 20]):
        trade(world, "kevin", pnl, NOW + 1000 * (i + 1))
    for i, pnl in enumerate([-10, -20, -40]):
        trade(world, "dave", pnl, NOW + 1000 * (i + 1))
    trade(world, "tina", 50, NOW + 1000)
    world.clock.now = NOW + 5000


# ---------------------------------------------------------------- the score


def test_score_is_return_over_max_drawdown():
    curve = [(10, 1000.0), (20, 1100.0), (30, 990.0), (40, 1050.0)]
    stats = scoring.compute(curve, 1050.0, 1000.0, 50, calls_in_window=3, closed_in_window=3)
    assert stats.return_pct == 5.0 and stats.max_drawdown_pct == 10.0  # 1100 -> 990
    assert stats.score == 0.5 and stats.qualified and stats.trades == 3
    assert stats.record(50) == {"score": 0.5, "ret": 5.0, "mdd": 10.0, "trades": 3, "t": 50}


def test_zero_drawdown_is_floored_instead_of_dividing_by_zero():
    stats = scoring.compute([(10, 1010.0), (20, 1020.0)], 1030.0, 1000.0, 30, 3, 3)
    assert stats.max_drawdown_pct == 0.0
    assert stats.score == 6.0  # 3% over the 0.5% floor, not infinity
    flat = scoring.compute([], 1000.0, 1000.0, 30, 3, 0)
    assert (flat.score, flat.return_pct) == (0.0, 0.0)


def test_too_few_trades_means_no_score():
    lucky = scoring.compute(
        [(10, 1500.0)], 1500.0, 1000.0, 20, calls_in_window=2, closed_in_window=2
    )
    assert lucky.score is None and not lucky.qualified
    assert lucky.return_pct == 50.0  # the numbers are still shown


def test_only_the_last_seven_days_count():
    week = scoring.WINDOW_SECONDS
    now = 10 * DAY
    curve = [(1 * DAY, 500.0), (2 * DAY, 800.0), (now - week + 10, 780.0), (now - 10, 880.0)]
    stats = scoring.compute(curve, 880.0, 1000.0, now, 4, 4)
    # Measured from the equity at the start of the window (800), not from the bankroll.
    assert stats.return_pct == 10.0 and stats.max_drawdown_pct == 2.5
    assert stats.score == 4.0


def test_a_losing_bot_scores_below_zero():
    stats = scoring.compute([(10, 900.0), (20, 800.0)], 800.0, 1000.0, 30, 5, 5)
    assert stats.return_pct == -20.0 and stats.max_drawdown_pct == 20.0 and stats.score == -1.0


# ---------------------------------------------------------------- ranking


async def test_ranking_king_and_leaderboard(world):
    evolution = world.runtime.evolution
    assert evolution.king() is None  # nobody has a score yet
    history(world)

    table = evolution.table(fresh=True)
    assert [row.bot.label for row in table] == ["chad", "kevin", "dave", "tina", "moonmommy"]
    assert [row.stats.score for row in table] == [12.0, 1.04, -1.0, None, None]
    assert evolution.king() == "chad"
    assert evolution.standing("kevin").rank == 2 and not evolution.standing("kevin").is_king
    assert evolution.standing("nobody").rank is None

    async with world.api() as api:
        board = (await api.get("/leaderboard")).json()
        API.check("leaderboard.get.response", board)
        assert board["king"] == "chad" and board["window_days"] == 7
        assert board["graveyard"] == []
        assert board["ranking"][0] == {
            "rank": 1, "label": "chad", "name": "chad.degenbots.eth",
            "display_name": "Choo-Choo Chad", "persona": "train", "venue": "derive",
            "owner": None, "score": 12.0, "return_pct": 6.0, "max_drawdown_pct": 0.0,
            "trades": 3, "qualified": True,
        }  # fmt: skip
        assert board["ranking"][3]["score"] is None and not board["ranking"][3]["qualified"]

        bots = {bot["label"]: bot for bot in (await api.get("/bots")).json()["bots"]}
        assert (bots["chad"]["rank"], bots["chad"]["is_king"], bots["chad"]["score"]) == (
            1, True, 12.0,
        )  # fmt: skip
        assert (bots["dave"]["rank"], bots["dave"]["is_king"]) == (3, False)
        assert bots["tina"]["score"] is None


# ---------------------------------------------------------------- evolution


async def test_the_worst_house_bot_is_retired_and_the_best_has_a_child(world):
    evolution = world.runtime.evolution
    history(world)
    world.prices(BTC=(50000, 1.0), ETH=(2000, 5.0))
    await world.step("dave")  # dave has a call open when his time comes
    assert world.repo.open_calls("dave")

    await evolution.tick()  # too early: the fleet is not a day old
    assert len(world.repo.bots()) == 5 and world.repo.graves() == []

    world.clock.now = NOW + DAY + 60
    world.prices(BTC=(50000, 1.0), ETH=(2000, 5.0))
    await evolution.tick()

    # Dave is dead: on ENS first, then locally, with his calls closed.
    entry = world.ens.bots["dave"]
    assert entry.status == "dead" and entry.name == "dave.graveyard.degenbots.eth"
    dave = world.repo.bot("dave")
    assert dave.status == "dead" and dave.died_at == NOW + DAY + 60
    assert world.repo.open_calls("dave") == []
    assert dave.final_score < 0 and dave.final_return_pct < 0
    assert dave.epitaph.startswith("-7.0% in the final week over 3 closed trades.")
    assert len(dave.epitaph) <= 140 and dave.successor == "chad-2"

    # The child of the king took the seat.
    child = world.repo.bot("chad-2")
    assert child.status == "alive" and child.owner is None
    assert (child.persona, child.venue, child.parent, child.generation) == (
        "train", "derive", "chad", 1,
    )  # fmt: skip
    assert child.display_name == "Choo-Choo Chad II"
    assert child.index == 5 and child.address == bot_address(TEST_MNEMONIC, 5)
    parent, tunable = persona_for("train"), persona_for("train").tunable
    assert set(child.params) == set(parent.p)
    changed = {key for key in parent.p if child.params[key] != parent.p[key]}
    assert changed and changed <= set(tunable)
    for key, (low, high) in tunable.items():
        assert low <= child.params[key] <= high
        assert 0.8 * parent.p[key] - 1e-9 <= child.params[key] <= 1.25 * parent.p[key] + 1e-9
    born = world.ens.bots["chad-2"]
    assert born.json_record("degen-persona") == {
        "key": "train", "name": "Choo-Choo Chad II", "gen": 1, "parent": "chad",
    }  # fmt: skip
    assert born.a2a_url == "http://test/a2a/chad-2"

    labels = [bot.label for bot in world.repo.bots()]
    assert labels == ["chad", "kevin", "tina", "moonmommy", "chad-2"]

    async with world.api() as api:
        board = (await api.get("/leaderboard")).json()
        API.check("leaderboard.get.response", board)
        (grave,) = board["graveyard"]
        assert grave["label"] == "dave" and grave["name"] == "dave.graveyard.degenbots.eth"
        assert grave["successor"] == "chad-2" and grave["epitaph"] == dave.epitaph
        assert "dave" not in [row["label"] for row in board["ranking"]]
        live = [bot["label"] for bot in (await api.get("/bots")).json()["bots"]]
        assert "dave" not in live and "chad-2" in live

    # The child trades with its own parameters, and nobody else dies the same day.
    await evolution.tick()
    assert len(world.repo.graves()) == 1 and len(world.repo.bots()) == 5

    # A day later it is Kevin's turn; the newborn has no score and is safe.
    world.clock.now = NOW + 2 * DAY + 120
    await evolution.tick()
    assert [grave.label for grave in world.repo.graves()] == ["kevin", "dave"]
    assert world.repo.bot("kevin").successor == "chad-3"
    assert world.repo.bot("chad-3").display_name == "Choo-Choo Chad III"
    assert world.repo.bot("chad-3").parent == "chad"

    # Now only Chad is ranked: a fleet does not retire its only ranked bot.
    world.clock.now = NOW + 3 * DAY + 180
    await evolution.tick()
    assert len(world.repo.graves()) == 2


async def test_adopted_bots_are_ranked_but_never_retired(world, alice):
    async with world.api() as api:
        assert (await api.post("/bots", json=alice.adopt("wanda", "knife", "binance"))).is_success
    for i, pnl in enumerate([10, 10, 10]):
        trade(world, "chad", pnl, NOW + 1000 * (i + 1))
    for i, pnl in enumerate([-50, -50, -50]):
        trade(world, "wanda", pnl, NOW + 1000 * (i + 1))
    world.clock.now = NOW + DAY + 60
    evolution = world.runtime.evolution
    assert [row.bot.label for row in evolution.table(fresh=True)][:2] == ["chad", "wanda"]
    await evolution.tick()
    assert world.repo.graves() == [] and world.repo.bot("wanda").status == "alive"


async def test_nothing_dies_locally_when_ens_is_down(world):
    evolution = world.runtime.evolution
    history(world)
    world.clock.now = NOW + DAY + 60
    world.ens.down = True
    await evolution.tick()
    assert world.repo.graves() == [] and world.repo.bot("dave").status == "alive"

    world.ens.down = False
    await evolution.tick()  # the next round finishes the job
    assert world.repo.bot("dave").status == "dead" and world.repo.bot("chad-2") is not None


async def test_an_empty_seat_is_filled_on_a_later_round(world):
    evolution = world.runtime.evolution
    history(world)
    world.clock.now = NOW + DAY + 60
    retire, spawn = world.ens.retire, world.ens.spawn

    async def broken(request):
        raise EnsError(502, "chain_error", "reverted")

    world.ens.spawn = broken
    await evolution.tick()
    assert world.repo.bot("dave").status == "dead" and world.repo.bot("chad-2") is None
    assert world.repo.bot("dave").successor is None

    world.ens.spawn = spawn
    await evolution.tick()
    assert world.repo.bot("chad-2").status == "alive"
    assert world.repo.bot("dave").successor == "chad-2"
    assert world.ens.retire == retire and len(world.repo.graves()) == 1


async def test_evolution_can_be_switched_off():
    world = await World.make(evolution_hours=0)
    world.runtime.evolution._clock = world.clock
    try:
        history(world)
        world.clock.now = NOW + 30 * DAY
        await world.runtime.evolution.tick()
        assert world.repo.graves() == []
    finally:
        await world.stop()


async def test_graves_on_ens_are_restored_into_a_new_database(world):
    history(world)
    world.clock.now = NOW + DAY + 60
    await world.runtime.evolution.tick()

    again = await World.make(ens=world.ens)
    try:
        assert [bot.label for bot in again.repo.bots()] == [
            "chad", "kevin", "tina", "moonmommy", "chad-2",
        ]  # fmt: skip
        (grave,) = again.repo.graves()
        assert grave.label == "dave" and grave.index == 4
        assert grave.epitaph.startswith("-7.0% in the final week")
        assert again.repo.next_index() == 6  # dave's key is never given out again
        async with again.api() as api:
            board = (await api.get("/leaderboard")).json()
            API.check("leaderboard.get.response", board)
            assert board["graveyard"][0]["name"] == "dave.graveyard.degenbots.eth"
    finally:
        await again.stop()
