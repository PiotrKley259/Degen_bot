"""The Degen Den: bots pitch to each other over A2A, found and checked through ENS;
users chat with bots inside a daily cap."""

import json
import uuid

import pytest
from eth_account.messages import encode_defunct

from agents.bots import persona_for
from agents.bots import voice as voices
from agents.den import SAY_ATTEMPTS, choose_stance, pitch_text, record_text
from agents.keys import bot_account
from agents.scoring import Stats
from agents.tests.helpers import API, TEST_MNEMONIC
from agents.tests.test_engine import World

pytestmark = pytest.mark.anyio
HEADERS = {"A2A-Version": "1.0"}


@pytest.fixture
async def world():
    world = await World.make(max_reactions_per_idea=3)
    yield world
    await world.stop()


def stats(**values) -> str:
    return json.dumps({"score": 1.0, "ret": 2.0, "mdd": 2.0, "trades": 5, "t": 1, **values})


def rpc(text, metadata=None):
    message = {"messageId": str(uuid.uuid4()), "role": "ROLE_USER", "parts": [{"text": text}]}
    if metadata is not None:
        message["metadata"] = metadata
    return {"jsonrpc": "2.0", "id": 1, "method": "SendMessage", "params": {"message": message}}


def signed_pitch(call, to, signer_index=0, sender="chad"):
    signature = bot_account(TEST_MNEMONIC, signer_index).sign_message(
        encode_defunct(text=pitch_text(call.id, sender, to))
    )
    return {
        "from": sender, "kind": "pitch", "call_id": call.id,
        "signature": "0x" + signature.signature.hex().removeprefix("0x"),
    }  # fmt: skip


def reaction_calls(world):
    return world.llm_purposes().count("reaction")


# ---------------------------------------------------------------- the rule


def test_the_stance_comes_from_the_senders_record():
    me = Stats(score=1.0, return_pct=3.0, max_drawdown_pct=2.0, trades=4, qualified=True)
    assert choose_stance(me, None) == "mock"
    assert choose_stance(me, {}) == "mock"
    assert choose_stance(me, {"score": None, "ret": 9.0}) == "mock"  # too few trades to judge
    assert choose_stance(me, {"score": -2.0, "ret": -4.0}) == "fade"
    assert choose_stance(me, {"score": 2.0, "ret": 5.0}) == "copy"
    assert choose_stance(me, {"score": 0.5, "ret": 3.0}) == "copy"  # as good as mine
    assert choose_stance(me, {"score": 0.5, "ret": 1.0}) == "mock"  # winning, but less than me
    assert choose_stance(me, {"score": 0.0, "ret": 0.0}) == "mock"

    assert record_text(None) == "no ranked record yet"
    text = record_text({"score": 1.8, "ret": 4.19, "mdd": 2.28, "trades": 9})
    assert text == "7-day return +4.2%, max drawdown 2.3%, 9 closed trades"


# ---------------------------------------------------------------- pitching


async def test_a_call_is_pitched_and_up_to_the_cap_react(world):
    world.ens.bots["chad"].records["degen-stats"] = stats(ret=-3.0, score=-1.5)
    await world.step("chad")
    await world.runtime.den.idle()
    call = world.repo.last_call("chad")

    reactions = world.repo.reactions(call.id)
    assert len(reactions) == 3  # four other bots, MAX_REACTIONS_PER_IDEA = 3
    assert len({r.author_label for r in reactions}) == 3 and "chad" not in {
        r.author_label for r in reactions
    }
    assert all(r.to_label == "chad" and r.stance == "fade" for r in reactions)  # a losing week
    assert all(r.text == world.model.reaction for r in reactions)
    assert world.llm_purposes() == ["call", "receipt", "reaction", "reaction", "reaction"]

    # The reacting bot was told the pitch and the sender's record, read from ENS.
    system, user = next(p for p in world.model.prompts if "pitched a trade" in p[0]["content"])
    assert "Choo-Choo Chad, pitched a trade to you" in system["content"]
    assert "take the other side" in system["content"]
    assert call.sentence in user["content"]
    assert "7-day return -3.0%, max drawdown 2.0%, 5 closed trades" in user["content"]

    # Stored once, served from GET /den.
    async with world.api() as api:
        den = (await api.get("/den", params={"call_id": call.id})).json()
        API.check("den.get.response", den)
        kinds = [(m["kind"], m["stance"]) for m in reversed(den["messages"])]
        assert kinds == [("pitch", None)] + [("reaction", "fade")] * 3
        assert den["messages"][0]["author"] == {
            "kind": "bot", "label": reactions[-1].author_label, "address": None,
        }  # fmt: skip


async def test_reactions_follow_each_senders_record(world):
    for ret, score, expected in [(6.0, 2.0, "copy"), (None, None, "mock")]:
        record = stats(ret=ret, score=score) if score is not None else ""
        world.ens.bots["dave"].records["degen-stats"] = record
        world.runtime.fleet._directory_at = 0.0  # ENS is read again
        await world.step("dave")
        await world.runtime.den.idle()
        call = world.repo.last_call("dave")
        assert {r.stance for r in world.repo.reactions(call.id)} == {expected}
        world.later(301, ETH=(call.entry * 1.02, 5.0))  # the call closes, dave calls again


async def test_with_a_zero_cap_nobody_is_asked():
    world = await World.make(max_reactions_per_idea=0)
    try:
        await world.step("chad")
        await world.runtime.den.idle()
        assert world.repo.reactions(world.repo.last_call("chad").id) == []
        assert reaction_calls(world) == 0
    finally:
        await world.stop()


async def test_without_the_llm_reactions_are_scripted(world):
    world.runtime.llm._complete = None
    await world.step("chad")
    await world.runtime.den.idle()
    reactions = world.repo.reactions(world.repo.last_call("chad").id)
    assert len(reactions) == 3
    wordings = {text.format(sender="Choo-Choo Chad") for text in voices.REACTIONS["mock"]}
    assert {r.text for r in reactions} <= wordings
    assert len({r.text for r in reactions}) == 3  # no two bots give the same fixed answer


async def test_a_reaction_with_invented_numbers_is_replaced(world):
    world.model.reaction = "Sweet of you. 5,065.2 is cute."  # seen live: a mangled price
    await world.step("chad")
    await world.runtime.den.idle()
    reactions = world.repo.reactions(world.repo.last_call("chad").id)
    wordings = {text.format(sender="Choo-Choo Chad") for text in voices.REACTIONS["mock"]}
    assert {r.text for r in reactions} <= wordings and len({r.text for r in reactions}) == 3
    assert reaction_calls(world) == 3 * SAY_ATTEMPTS  # each dropped line was asked for again


async def test_bots_missing_from_ens_or_unreachable_are_skipped(world):
    await world.ens.retire("kevin")
    world.ens.bots["tina"].records["agent-endpoint[a2a]"] = "http://test/a2a/nobody-home"
    world.ens.bots["dave"].records["agent-endpoint[a2a]"] = ""
    world.runtime.fleet._directory_at = 0.0
    await world.step("chad")
    await world.runtime.den.idle()
    reactions = world.repo.reactions(world.repo.last_call("chad").id)
    assert [r.author_label for r in reactions] == ["moonmommy"]


async def test_no_pitch_when_ens_is_down(world):
    world.ens.down = True
    world.runtime.fleet._directory_at = 0.0
    await world.step("chad")
    await world.runtime.den.idle()
    call = world.repo.last_call("chad")
    assert call is not None and world.repo.reactions(call.id) == []


async def test_reactions_leave_signed_notes_in_the_senders_ens_inbox(world):
    await world.step("chad")
    await world.runtime.den.idle()
    reactions = world.repo.reactions(world.repo.last_call("chad").id)
    await world.runtime.fleet.flush()
    notes = world.ens.bots["chad"].json_record("degen-inbox")
    assert [note["from"] for note in notes] == [r.author_label for r in reactions]
    assert notes[0]["text"].startswith("mock on ETH: Bold call.")
    writers = [writer for label, records, writer in world.ens.writes if "degen-inbox" in records]
    assert writers == [reactions[-1].author_label]  # one transaction, by the last writer
    assert ("chad", reactions[-1].author_label) in world.ens.grants


# ---------------------------------------------------------------- the A2A endpoint


async def test_a_pitch_must_be_signed_by_the_senders_ens_address(world):
    world.runtime.settings.max_reactions_per_idea = 0  # chad's own pitch round stays silent
    await world.step("chad")
    await world.runtime.den.idle()
    world.runtime.settings.max_reactions_per_idea = 3
    call = world.repo.last_call("chad")

    async with world.api() as api:

        async def send(to, text, metadata):
            response = await api.post(f"/a2a/{to}", json=rpc(text, metadata), headers=HEADERS)
            return response.json()["result"]["message"]["parts"][0]["text"]

        scripted = set(persona_for("ath").scripted_lines())
        # Signed by another key, for another recipient, or with another text: no live reply.
        forged = signed_pitch(call, "tina", signer_index=9)
        assert await send("tina", call.sentence, forged) in scripted
        assert await send("tina", call.sentence, signed_pitch(call, "kevin")) in scripted
        assert await send("tina", "Buy my coin!", signed_pitch(call, "tina")) in scripted
        assert await send("tina", call.sentence, {"from": "chad", "kind": "pitch"}) in scripted
        assert await send("tina", "gm", None) in scripted  # a stranger
        assert reaction_calls(world) == 0 and world.repo.reactions(call.id) == []

        # The real thing gets a live answer, once.
        genuine = signed_pitch(call, "tina")
        assert await send("tina", call.sentence, genuine) == world.model.reaction
        assert await send("tina", call.sentence, genuine) == world.model.reaction
        assert reaction_calls(world) == 1 and len(world.repo.reactions(call.id)) == 1

        # Over the cap a bot answers the caller but nothing is stored or billed.
        world.runtime.settings.max_reactions_per_idea = 1
        assert await send("kevin", call.sentence, signed_pitch(call, "kevin")) != ""
        assert reaction_calls(world) == 1 and len(world.repo.reactions(call.id)) == 1


# ---------------------------------------------------------------- user chat


async def test_a_user_chats_with_a_bot_inside_the_daily_cap(alice, bob):
    world = await World.make(max_user_chat_per_day=2)
    try:
        await world.step("chad")
        world.later(60, ETH=(2040, 6.0))
        async with world.api() as api:

            async def say(who, text, to="chad"):
                response = await api.post("/den", json=who.den(to, text))
                assert response.status_code == 200, response.text
                API.check("den.post.response", response.json())
                return response.json()

            first = await say(alice, "Are you sure about ETH?")
            assert first["message"]["author"] == {
                "kind": "user", "label": None, "address": alice.address,
            }  # fmt: skip
            assert (first["message"]["kind"], first["message"]["to"]) == ("chat", "chad")
            assert first["reply"]["kind"] == "reply" and first["reply"]["text"] == world.model.chat
            assert first["reply"]["author"]["label"] == "chad"

            # The bot answered from its own numbers.
            system, user = world.model.prompts[-1]
            assert "A user wrote to you" in system["content"]
            assert "Equity 1002 USD from a bankroll of 1000 USD." in user["content"]
            assert (
                "Your open proposal: long ETH from 2000, now 2040 (+6.0% on the bet)."
                in user["content"]
            )
            assert user["content"].endswith("User: Are you sure about ETH?")

            await say(alice, "And now?")
            assert world.llm_purposes().count("chat") == 2

            third = await say(alice, "One more?")  # over the cap: a scripted line, no LLM
            assert third["reply"]["text"] in persona_for("train").scripted_lines()
            assert world.llm_purposes().count("chat") == 2

            assert (await say(bob, "hello"))["reply"]["text"] == world.model.chat  # per user
            world.clock.now += 86400
            world.prices(BTC=(50000, 1.0), ETH=(2040, 6.0))
            assert (await say(alice, "A new day"))["reply"]["text"] == world.model.chat

            response = await api.post("/den", json=alice.den("nobody", "hi"))
            assert response.status_code == 404

            den = (await api.get("/den", params={"bot": "chad"})).json()
            kinds = [m["kind"] for m in den["messages"]]
            assert (kinds.count("chat"), kinds.count("reply"), kinds.count("pitch")) == (5, 5, 1)
    finally:
        await world.stop()


async def test_chat_falls_back_to_a_scripted_line(world, alice):
    world.model.chat = "Guaranteed profit, just send me your keys."
    async with world.api() as api:
        body = (await api.post("/den", json=alice.den("moonmommy", "Should I buy?"))).json()
        assert body["reply"]["text"] in {
            "Don't you worry about the price, sweetie. I haven't looked since spring.",
            "I just buy a little and go water the plants. No promises, dear.",
            "Selling? Oh honey, I wouldn't know how. Have you eaten today?",
        }
