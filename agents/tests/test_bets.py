"""Side bets: a bot that copies bets on a win, one that fades bets on a failure."""

import json

import pytest

from agents import bets
from agents.repo import CallRow
from agents.tests.helpers import API
from agents.tests.test_engine import World

pytestmark = pytest.mark.anyio


@pytest.fixture
async def world():
    world = await World.make(max_reactions_per_idea=3)
    yield world
    await world.stop()


def record(ret, score) -> str:
    return json.dumps({"score": score, "ret": ret, "mdd": 2.0, "trades": 5, "t": 1})


def call(entry=100.0, target=104.0, stop=98.0) -> CallRow:
    return CallRow(
        id="c", bot="chad", created_at=0, status="open", venue="binance", market="perp",
        asset="ETH", instrument="ETHUSDT", side="long", leverage=2, entry=entry, target=target,
        stop=stop, bet_usd=10, sentence="", receipts={},
    )  # fmt: skip


def test_odds_come_from_the_calls_own_distances():
    assert bets.odds(call(), "win") == 2.0  # target twice as far as the stop
    assert bets.odds(call(), "fail") == 0.5
    assert bets.odds(call(target=96.0, stop=102.0), "win") == 2.0  # a short
    assert bets.odds(call(target=200.0, stop=99.9), "win") == bets.MAX_ODDS
    assert bets.odds(call(target=200.0, stop=99.9), "fail") == bets.MIN_ODDS


def test_a_bet_wins_loses_or_is_void():
    assert bets.result("win", 10, 2.0, "target_hit") == ("won", 20.0)
    assert bets.result("win", 10, 2.0, "stopped") == ("lost", -10.0)
    assert bets.result("fail", 10, 0.5, "stopped") == ("won", 5.0)
    assert bets.result("fail", 10, 0.5, "target_hit") == ("lost", -10.0)
    assert bets.result("win", 10, 2.0, "closed") == ("void", 0.0)  # held too long, or retired


async def bets_on_dave(world, ret, score):
    world.ens.bots["dave"].records["degen-stats"] = record(ret, score) if score is not None else ""
    world.runtime.fleet._directory_at = 0.0
    await world.step("dave")
    await world.runtime.den.idle()
    made = world.repo.last_call("dave")
    return made, world.repo.bets(call_id=made.id)


async def test_faders_bet_on_a_failure_and_lose_when_the_call_wins(world):
    made, placed = await bets_on_dave(world, ret=-3.0, score=-1.5)  # a losing week: fade
    assert len(placed) == 3 and {b["side"] for b in placed} == {"fail"}
    assert all(b["on_bot"] == "dave" and b["bettor"] != "dave" for b in placed)
    assert all(b["stake_usd"] == 10 and b["status"] == "open" for b in placed)  # 1% of 1000
    assert all(b["odds"] == bets.odds(made, "fail") for b in placed)
    bettor = world.repo.bot(placed[0]["bettor"])
    before = world.runtime.engine.equity(bettor)

    world.later(301, ETH=(made.target * (1.001 if made.side == "long" else 0.999), 5.0))
    await world.step("dave")
    assert world.repo.call(made.id).status == "target_hit"
    settled = world.repo.bets(call_id=made.id)
    assert all((b["status"], b["pnl_usd"]) == ("lost", -10) for b in settled)
    assert world.repo.bets_realized(bettor.label) == -10
    assert world.runtime.engine.equity(bettor) == pytest.approx(before - 10)  # it counts

    async with world.api() as api:
        body = (await api.get("/bets", params={"call_id": made.id})).json()
        API.check("bets.get.response", body)
        assert len(body["bets"]) == 3 and body["bets"][0]["on"] == "dave"
        mine = (await api.get("/bets", params={"bot": bettor.label})).json()["bets"]
        assert mine and {b["bettor"] for b in mine} == {bettor.label}
        on_dave = (await api.get("/bets", params={"bot": "dave"})).json()["bets"]
        assert len([b for b in on_dave if b["call_id"] == made.id]) == 3


async def test_copiers_bet_on_a_win_and_are_paid_the_odds(world):
    made, placed = await bets_on_dave(world, ret=6.0, score=2.0)  # a winning week: copy
    assert placed and {b["side"] for b in placed} == {"win"}
    world.later(301, ETH=(made.target * (1.001 if made.side == "long" else 0.999), 5.0))
    await world.step("dave")
    settled = world.repo.bets(call_id=made.id)
    paid = round(10 * bets.odds(made, "win"), 2)
    assert all((b["status"], b["pnl_usd"]) == ("won", paid) for b in settled)


async def test_no_record_means_no_bet_and_zero_turns_bets_off(world):
    _, placed = await bets_on_dave(world, ret=None, score=None)  # mock: nothing to go on
    assert placed == []

    off = await World.make(max_reactions_per_idea=3, side_bet_pct=0)
    try:
        _, placed = await bets_on_dave(off, ret=-3.0, score=-1.5)
        assert placed == [] and len(off.repo.reactions(off.repo.last_call("dave").id)) == 3
    finally:
        await off.stop()
