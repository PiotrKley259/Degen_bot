"""The fleet and ENS: startup sync, adoption, and the records the bots write."""

import json

import httpx2 as httpx
import pytest

from agents.bots import persona_for
from agents.ens.client import EnsError, FakeEns, HttpEns, Spawn
from agents.keys import bot_address
from agents.tests.helpers import API, ENS, TEST_MNEMONIC
from agents.tests.test_engine import NOW, World

pytestmark = pytest.mark.anyio


@pytest.fixture
async def world():
    world = await World.make()
    yield world
    await world.stop()


# ---------------------------------------------------------------- startup


async def test_house_bots_are_registered_on_ens_with_their_records(world):
    listed = {bot.label: bot for bot in await world.ens.list_bots()}
    assert list(listed) == ["chad", "kevin", "tina", "moonmommy", "dave"]
    chad = listed["chad"]
    assert chad.name == "chad.degenbots.eth" and chad.status == "alive"
    assert chad.address == bot_address(TEST_MNEMONIC, 0) == world.repo.bot("chad").address
    assert chad.a2a_url == "http://test/a2a/chad"
    assert chad.records["degen-venue"] == "derive" and chad.records["degen-index"] == "0"
    assert chad.records["degen-owner"] == ""
    assert chad.json_record("degen-persona") == {
        "key": "train", "name": "Choo-Choo Chad", "gen": 0, "parent": None,
    }  # fmt: skip
    context = chad.records["agent-context"]
    assert "gym bro" in context and "http://test/a2a/chad" in context and "testnet" in context
    assert [listed[label].records["degen-index"] for label in listed] == list("01234")
    assert world.runtime.fleet.status() == {
        "synced": True, "last_error": None, "pending_records": 0,
    }  # fmt: skip


async def test_the_spawn_request_matches_the_shared_schema(world):
    fleet = world.runtime.fleet
    bot = world.repo.bot("tina")
    request = fleet._spawn_request(bot, persona_for("ath"))
    ENS.check("bots.post.request", request.body())


async def test_sync_waits_for_ens_and_recovers():
    ens = FakeEns("degenbots.eth", TEST_MNEMONIC)
    ens.down = True
    world = World(ens=ens)
    try:
        assert not await world.runtime.fleet.sync()
        assert world.repo.bots() == []
        assert "unreachable" in world.runtime.fleet.status()["last_error"]
        ens.down = False
        assert await world.runtime.fleet.sync()
        assert len(world.repo.bots()) == 5 and len(ens.bots) == 5
        assert await world.runtime.fleet.sync()  # again: nothing is registered twice
        assert len(world.repo.bots()) == 5 and len(ens.bots) == 5
    finally:
        await world.stop()


async def test_a_lost_database_is_rebuilt_from_ens(world, alice):
    async with world.api() as api:
        assert (await api.post("/bots", json=alice.adopt("wanda", "knife", "binance"))).is_success
    await world.ens.retire("dave", "He was due.")

    again = await World.make(ens=world.ens, public_base_url="https://api.example.org")
    try:
        bots = {bot.label: bot for bot in again.repo.bots()}
        assert set(bots) == {"chad", "kevin", "tina", "moonmommy", "wanda"}  # dave stays dead
        wanda = bots["wanda"]
        assert (wanda.index, wanda.persona, wanda.venue) == (5, "knife", "binance")
        assert wanda.owner == alice.address and wanda.address == bot_address(TEST_MNEMONIC, 5)
        # The startup spawn moved every endpoint to the new public address.
        listed = {bot.label: bot for bot in await world.ens.list_bots()}
        assert listed["chad"].a2a_url == "https://api.example.org/a2a/chad"
        assert listed["wanda"].a2a_url == "https://api.example.org/a2a/wanda"
        assert again.repo.next_index() == 6
    finally:
        await again.stop()


async def test_a_bot_retired_on_ens_stops_locally(world):
    await world.ens.retire("kevin")
    assert await world.runtime.fleet.sync()
    assert world.repo.bot("kevin").status == "dead"
    assert "kevin" not in [bot.label for bot in world.repo.bots()]
    assert not world.repo.label_taken("nobody") and world.repo.label_taken("kevin")


async def test_bots_of_another_mnemonic_are_refused():
    other = "legal winner thank year wave sausage worth useful legal winner thank yellow"
    ens = FakeEns("degenbots.eth", other)
    await ens.spawn(Spawn("chad", 0, "train", "derive", "Chad", "ctx", "http://x/a2a/chad"))
    world = World(ens=ens)
    try:
        assert not await world.runtime.fleet.sync()  # kevin's spawn returns a foreign address
        assert world.repo.bot("chad") is None
        assert "address_mismatch" in world.runtime.fleet.status()["last_error"]
    finally:
        await world.stop()


# ---------------------------------------------------------------- adoption


async def test_a_user_adopts_their_own_bot(world, alice, bob):
    async with world.api() as api:
        response = await api.post(
            "/bots", json=alice.adopt("wagmi-wanda", "moon", "derive", 250, 25)
        )
        assert response.status_code == 200
        body = response.json()
        API.check("bots.post.response", body)
        bot = body["bot"]
        assert (bot["label"], bot["index"], bot["owner"]) == ("wagmi-wanda", 5, alice.address)
        assert bot["name"] == "wagmi-wanda.degenbots.eth" and not bot["linked"]
        assert bot["address"] == bot_address(TEST_MNEMONIC, 5)
        assert bot["limits"] == {"bankroll_usd": 250, "max_bet_usd": 25, "mode": "ask_first"}
        assert bot["display_name"] == "Wagmi Wanda (Moon Mommy)"

        entry = world.ens.bots["wagmi-wanda"]
        assert entry.records["degen-owner"] == alice.address
        assert entry.records["degen-index"] == "5"

        mine = (await api.get("/bots", params={"owner": alice.address})).json()["bots"]
        assert [b["label"] for b in mine] == ["wagmi-wanda"]
        assert len((await api.get("/bots")).json()["bots"]) == 6

        # One bot per user, labels are unique, some labels are reserved.
        second = await api.post("/bots", json=alice.adopt("second"))
        assert (second.status_code, second.json()["error"]["code"]) == (409, "bot_limit")
        taken = await api.post("/bots", json=bob.adopt("wagmi-wanda"))
        assert (taken.status_code, taken.json()["error"]["code"]) == (409, "label_taken")
        for label in ("chad", "graveyard"):
            response = await api.post("/bots", json=bob.adopt(label))
            assert (response.status_code, response.json()["error"]["code"]) == (409, "label_taken")

        # The adopted bot trades on paper right away, with its owner's bankroll.
        world.later(1)
        await world.step("wagmi-wanda")
        call = world.repo.last_call("wagmi-wanda")
        assert call.bet_usd == 10.0  # Moon Mommy's 4% of 250 USD
        assert (await api.get("/a2a/wagmi-wanda/.well-known/agent-card.json")).status_code == 200


async def test_adoption_fails_cleanly_when_ens_is_down(world, alice):
    world.ens.down = True
    async with world.api() as api:
        response = await api.post("/bots", json=alice.adopt("wanda"))
        assert (response.status_code, response.json()["error"]["code"]) == (503, "not_ready")
        API.check("error", response.json())
    assert world.repo.bot("wanda") is None and world.repo.next_index() == 5


# ---------------------------------------------------------------- records


async def test_idea_and_stats_are_written_after_calls_and_closes(world):
    fleet = world.runtime.fleet
    await world.step("chad")
    call = world.repo.last_call("chad")
    assert list(fleet.pending()) == ["chad"]
    assert await fleet.flush() == 1 and fleet.pending() == {}
    idea = world.ens.bots["chad"].json_record("degen-idea")
    assert idea == {
        "id": call.id, "asset": "ETH", "side": "long", "lev": 3.0, "entry": 2000.0,
        "target": 2080.0, "stop": 1960.0, "t": NOW,
    }  # fmt: skip
    assert " " not in world.ens.bots["chad"].records["degen-idea"]  # compact JSON
    ENS.check("records.patch.request", {"records": world.ens.writes[-1][1]})

    world.later(60, ETH=(2090, 9.0))
    await world.step("chad")  # target hit
    assert await fleet.flush() == 1  # idea and stats travel in one transaction
    records = world.ens.bots["chad"].records
    assert records["degen-idea"] == ""
    stats = json.loads(records["degen-stats"])
    assert stats == {"score": None, "ret": 0.34, "mdd": 0.0, "trades": 1, "t": NOW + 60}
    assert await fleet.flush() == 0  # nothing new, nothing sent


async def test_unannounced_calls_do_not_reach_ens():
    world = await World.make(max_ideas_per_bot_hour=0)
    try:
        await world.step("chad")
        assert world.repo.last_call("chad") is not None
        assert world.runtime.fleet.pending() == {}
    finally:
        await world.stop()


async def test_failed_writes_are_kept_and_newer_values_win(world):
    fleet = world.runtime.fleet
    fleet._mark("chad", "degen-status", "alive")
    fleet._mark("chad", "degen-idea", "old")
    world.ens.down = True
    assert await fleet.flush() == 0
    assert fleet.pending() == {"chad": {"degen-status": "alive", "degen-idea": "old"}}
    fleet._mark("chad", "degen-idea", "new")
    world.ens.down = False
    assert await fleet.flush() == 1
    assert world.ens.bots["chad"].records["degen-idea"] == "new"
    assert world.ens.bots["chad"].records["degen-status"] == "alive"

    fleet._mark("ghost", "degen-idea", "x")  # not on ENS: dropped, not retried forever
    assert await fleet.flush() == 0 and fleet.pending() == {}


async def test_inbox_notes_are_written_by_the_other_bots_key(world):
    fleet = world.runtime.fleet
    for i in range(7):
        fleet.leave_note("chad", "tina", f"note {i} " + "x" * 200)
    assert await fleet.flush() == 1
    assert world.ens.grants == {("chad", "tina")}
    label, records, writer = world.ens.writes[-1]
    assert (label, writer, list(records)) == ("chad", "tina", ["degen-inbox"])
    notes = world.ens.bots["chad"].json_record("degen-inbox")
    assert len(notes) == 5 and notes[0]["text"].startswith("note 2")
    assert all(len(note["text"]) <= 140 and note["from"] == "tina" for note in notes)

    fleet.leave_note("chad", "kevin", "hello")
    fleet.leave_note("chad", "tina", "again")
    await fleet.flush()
    assert world.ens.grants == {("chad", "tina")}  # tina wrote last and already had the right
    assert world.ens.bots["chad"].json_record("degen-inbox")[-2]["from"] == "kevin"


# ---------------------------------------------------------------- HTTP client


async def test_http_client_speaks_the_shared_contract():
    seen = []
    example = ENS.example("bots.get.response")

    def service(request: httpx.Request) -> httpx.Response:
        seen.append(request)
        path, method = request.url.path, request.method
        if (method, path) == ("GET", "/bots"):
            return httpx.Response(200, json=example)
        if (method, path) == ("POST", "/bots"):
            ENS.check("bots.post.request", json.loads(request.content))
            return httpx.Response(201, json=ENS.example("bots.post.response"))
        if (method, path) == ("PATCH", "/bots/chad/records"):
            ENS.check("records.patch.request", json.loads(request.content))
            return httpx.Response(200, json=ENS.example("records.patch.response"))
        if (method, path) == ("POST", "/bots/chad/inbox-writers"):
            return httpx.Response(200, json={})
        if (method, path) == ("POST", "/bots/dave-1/retire"):
            ENS.check("retire.post.request", json.loads(request.content))
            return httpx.Response(200, json=ENS.example("retire.post.response"))
        return httpx.Response(
            409, json={"error": {"code": "label_taken", "message": "belongs to another key"}}
        )

    async with httpx.AsyncClient(transport=httpx.MockTransport(service)) as client:
        ens = HttpEns(client, "http://127.0.0.1:8787/", token="s3cret")
        (chad,) = await ens.list_bots()
        assert seen[-1].headers["Authorization"] == "Bearer s3cret"
        assert (chad.label, chad.status) == ("chad", "alive")
        assert chad.a2a_url == example["bots"][0]["records"]["agent-endpoint[a2a]"]
        assert chad.json_record("degen-stats")["score"] == 1.84

        spawned = await ens.spawn(Spawn("chad", 0, "train", "derive", "Chad", "ctx", "http://x/a"))
        assert spawned.index == 0 and spawned.name == "chad.degenbots.eth"
        await ens.patch_records("chad", {"degen-idea": ""})
        await ens.patch_records("chad", {"degen-inbox": "[]"}, writer="tina")
        assert json.loads(seen[-1].content)["writer"] == "tina"
        await ens.allow_inbox_writer("chad", "tina")
        assert await ens.retire("dave-1", "x" * 200) == "dave-1.graveyard.degenbots.eth"
        assert len(json.loads(seen[-1].content)["epitaph"]) == 140

        with pytest.raises(EnsError) as caught:
            await ens.patch_records("kevin", {"degen-idea": ""})
        assert (caught.value.status, caught.value.code) == (409, "label_taken")

    def offline(request):
        raise httpx.ConnectError("refused")

    async with httpx.AsyncClient(transport=httpx.MockTransport(offline)) as client:
        with pytest.raises(EnsError) as caught:
            await HttpEns(client, "http://127.0.0.1:8787").list_bots()
        assert caught.value.code == "unreachable"


# ---------------------------------------------------------------- retired personalities


async def test_a_retired_personality_gets_no_house_bot_and_cannot_be_adopted(alice):
    world = await World.make(retired_personas="moon")
    try:
        # Moon Mommy's seat stays empty and every other bot keeps its own key number.
        assert [(bot.label, bot.index) for bot in world.repo.bots()] == [
            ("chad", 0), ("kevin", 1), ("tina", 2), ("dave", 4),
        ]  # fmt: skip
        assert world.runtime.evolution.seats == 4
        async with world.api() as api:
            refused = await api.post("/bots", json=alice.adopt("wanda", "moon"))
            assert refused.status_code == 422
            assert "moon personality is retired" in refused.json()["error"]["message"]
            adopted = await api.post("/bots", json=alice.adopt("wanda", "knife", "binance"))
            assert adopted.status_code == 200
    finally:
        await world.stop()


async def test_a_bot_with_a_retired_personality_runs_until_it_is_retired():
    """The switch is flipped on a fleet that already has Moon Mommy: she stays until the
    operator retires her, and no child takes her seat."""
    ens = FakeEns("degenbots.eth", TEST_MNEMONIC)
    first = await World.make(ens=ens)
    await first.stop()
    world = await World.make(ens=ens, retired_personas="moon")
    try:
        world.runtime.evolution._clock = world.clock
        assert world.repo.bot("moonmommy").status == "alive"
        async with world.api() as api:
            assert (await api.post("/admin/bots/moonmommy/retire")).status_code == 200
        await world.runtime.evolution.tick()
        assert [bot.label for bot in world.repo.bots()] == ["chad", "kevin", "tina", "dave"]
        assert [grave.label for grave in world.repo.graves()] == ["moonmommy"]
    finally:
        await world.stop()
