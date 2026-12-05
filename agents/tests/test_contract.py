"""The contract in shared/ holds: schemas are valid, examples match them, the
pydantic models agree with the examples, and every MOCK=1 response matches
its schema."""

import pytest
from fastapi.testclient import TestClient
from jsonschema import Draft202012Validator

from agents.api import models
from agents.app import create_app
from agents.config import Settings
from agents.tests.helpers import API, ENS, Signer

MODELS = {
    "bots.get.response": models.BotsResponse,
    "bots.post.request": models.AdoptRequest,
    "bots.post.response": models.AdoptResponse,
    "bots-retire.post.request": models.RetireRequest,
    "bots-retire.post.response": models.RetireResponse,
    "options.get.response": models.OptionsResponse,
    "calls.get.response": models.CallsResponse,
    "call-action.post.request": models.CallActionRequest,
    "call-action.post.response": models.CallActionResponse,
    "den.get.response": models.DenResponse,
    "den.post.request": models.DenPostRequest,
    "den.post.response": models.DenPostResponse,
    "leaderboard.get.response": models.LeaderboardResponse,
    "bets.get.response": models.BetsResponse,
    "trades.post.response": models.TradesResponse,
    "account.post.response": models.AccountResponse,
    "venues-derive.post.request": models.LinkDeriveRequest,
    "venues-binance.post.request": models.LinkBinanceRequest,
    "venue.post.response": models.VenueLink,
    "error": models.ErrorResponse,
}
WALLET = "0x70997970C51812dc3A010C7d01b50e0d17dc79C8"
PAIRS = [(schemas, name) for schemas in (API, ENS) for name in schemas.names() if name != "common"]
IDS = [f"{schemas.folder.name}/{name}" for schemas, name in PAIRS]


# ---------------------------------------------------------------- shared/ itself


@pytest.mark.parametrize("schemas", [API, ENS], ids=["api", "ens"])
def test_schemas_are_valid_json_schema(schemas):
    assert "common" in schemas.names()
    for name in schemas.names():
        Draft202012Validator.check_schema(schemas.schema(name))


@pytest.mark.parametrize(("schemas", "name"), PAIRS, ids=IDS)
def test_example_matches_its_schema(schemas, name):
    schemas.check(name, schemas.example(name))


def test_every_api_schema_has_a_model():
    assert set(MODELS) == set(API.names()) - {"common"}


@pytest.mark.parametrize("name", sorted(MODELS))
def test_example_round_trips_through_its_model(name):
    """The model accepts the example and gives back the same payload."""
    example = API.example(name)
    parsed = MODELS[name].model_validate(example)
    dumped = parsed.model_dump(mode="json", exclude_unset=True)
    API.check(name, dumped)
    assert dumped == example


# ---------------------------------------------------------------- MOCK=1 reads


def test_bots(client):
    body = client.get("/bots").json()
    API.check("bots.get.response", body)
    assert [bot["label"] for bot in body["bots"]] == ["chad", "kevin", "tina", "moonmommy", "dave"]
    assert {bot["persona"] for bot in body["bots"]} == {
        "train", "knife", "ath", "moon", "martingale"
    }  # fmt: skip
    assert sum(bot["is_king"] for bot in body["bots"]) == 1
    assert all(bot["position"] is not None for bot in body["bots"])


def test_calls(client):
    body = client.get("/calls", params={"limit": 100}).json()
    API.check("calls.get.response", body)
    calls = body["calls"]
    assert len(calls) == 10 and body["next_cursor"] is None
    times = [call["created_at"] for call in calls]
    assert times == sorted(times, reverse=True)
    for call in calls:
        candles = call["receipts"]["chart"]["candles"]
        assert len(candles) == 48
        assert candles[-1]["c"] == call["entry"]
        assert all(c["l"] <= min(c["o"], c["c"]) and c["h"] >= max(c["o"], c["c"]) for c in candles)
        assert (call["result"] is None) == (call["status"] == "open")
        above = call["target"] > call["entry"] > call["stop"]
        below = call["target"] < call["entry"] < call["stop"]
        assert above if call["side"] == "long" else below


def test_calls_pagination_and_filters(client):
    seen, cursor = [], None
    while True:
        params = {"limit": 3} | ({"cursor": cursor} if cursor else {})
        body = client.get("/calls", params=params).json()
        API.check("calls.get.response", body)
        seen += [call["id"] for call in body["calls"]]
        cursor = body["next_cursor"]
        if cursor is None:
            break
    assert len(seen) == len(set(seen)) == 10

    stopped = client.get("/calls", params={"bot": "dave", "status": "stopped"}).json()["calls"]
    assert len(stopped) == 2
    assert all(call["bot"] == "dave" and call["status"] == "stopped" for call in stopped)


def test_den(client):
    body = client.get("/den", params={"limit": 100}).json()
    API.check("den.get.response", body)
    messages = body["messages"]
    assert {m["kind"] for m in messages} == {"pitch", "reaction", "chat", "reply"}
    times = [m["created_at"] for m in messages]
    assert times == sorted(times, reverse=True)

    call_id = client.get("/calls").json()["calls"][0]["id"]
    thread = client.get("/den", params={"call_id": call_id}).json()["messages"]
    assert thread and all(m["call_id"] == call_id for m in thread)
    assert [m["kind"] for m in thread].count("pitch") == 1

    for message in client.get("/den", params={"bot": "tina"}).json()["messages"]:
        assert "tina" in (message["author"]["label"], message["to"])


def test_bets(client):
    body = client.get("/bets").json()
    API.check("bets.get.response", body)
    bets = body["bets"]
    calls = {
        call["id"]: call for call in client.get("/calls", params={"limit": 100}).json()["calls"]
    }
    assert bets and {bet["side"] for bet in bets} <= {"win", "fail"}
    for bet in bets:
        call = calls[bet["call_id"]]
        assert bet["on"] == call["bot"] != bet["bettor"]
        assert (bet["status"] == "open") == (call["status"] == "open") == (bet["pnl_usd"] is None)
    one = bets[0]
    for params in ({"bot": one["bettor"]}, {"call_id": one["call_id"]}):
        found = client.get("/bets", params=params).json()["bets"]
        assert one in found and len(found) <= len(bets)


def test_leaderboard(client):
    body = client.get("/leaderboard").json()
    API.check("leaderboard.get.response", body)
    assert [row["rank"] for row in body["ranking"]] == [1, 2, 3, 4, 5]
    scores = [row["score"] for row in body["ranking"]]
    assert scores == sorted(scores, reverse=True)
    assert body["king"] == body["ranking"][0]["label"]
    assert body["ranking"][-1]["label"] == "dave"
    assert len(body["graveyard"]) == 2


# ---------------------------------------------------------------- MOCK=1 writes


def test_adopt_link_and_trade_flow(client, alice, bob):
    adopted = client.post("/bots", json=alice.adopt("wagmi-wanda"))
    assert adopted.status_code == 200, adopted.text
    API.check("bots.post.response", adopted.json())
    bot = adopted.json()["bot"]
    assert bot["owner"] == alice.address and bot["linked"] is False and bot["index"] == 5

    mine = client.get("/bots", params={"owner": alice.address}).json()
    API.check("bots.get.response", mine)
    assert [b["label"] for b in mine["bots"]] == ["wagmi-wanda"]
    API.check("leaderboard.get.response", client.get("/leaderboard").json())

    linked = client.post("/venues/derive", json=alice.link_derive("wagmi-wanda", WALLET, 30769))
    assert linked.status_code == 200, linked.text
    API.check("venue.post.response", linked.json())
    assert linked.json()["session_key"] == bot["address"]
    assert client.get("/bots", params={"owner": alice.address}).json()["bots"][0]["linked"] is True

    client.post("/bots", json=bob.adopt("bobs-knife", persona="knife", venue="binance"))
    binance = client.post(
        "/venues/binance", json=bob.link_binance("bobs-knife", "K" * 64, "S" * 64)
    )
    assert binance.status_code == 200, binance.text
    API.check("venue.post.response", binance.json())
    assert binance.json()["session_key"] is None and "S" * 64 not in binance.text


def test_follow_and_fade(client, alice):
    call = client.get("/calls", params={"status": "open"}).json()["calls"][0]

    followed = client.post(f"/calls/{call['id']}/follow", json=alice.action(call["id"], "follow"))
    assert followed.status_code == 200, followed.text
    API.check("call-action.post.response", followed.json())
    assert followed.json()["status"] == "placed"
    assert followed.json()["order"]["side"] == call["side"]

    faded = client.post(f"/calls/{call['id']}/fade", json=alice.action(call["id"], "fade", 19.99))
    API.check("call-action.post.response", faded.json())
    assert faded.json()["order"]["side"] != call["side"]
    assert faded.json()["order"]["notional_usd"] == round(19.99 * call["leverage"], 2)

    after = next(c for c in client.get("/calls").json()["calls"] if c["id"] == call["id"])
    assert (after["follows"], after["fades"]) == (call["follows"] + 1, call["fades"] + 1)


def test_my_trades_are_private_and_add_up(client, alice, bob):
    """POST /device/trades: the wallet's own orders, read with its device session."""
    from eth_account.messages import encode_defunct

    origin = {"Origin": "http://localhost:3000"}

    def session(signer):
        challenge = client.post(
            "/device/challenge", headers=origin, json={"user": signer.address}
        ).json()
        signed = signer._account.sign_message(encode_defunct(text=challenge["message"]))
        login = client.post(
            "/device/login",
            headers={**origin, "Authorization": "Bearer " + challenge["token"]},
            json={
                "user": signer.address,
                "signature": "0x" + signed.signature.hex().removeprefix("0x"),
            },
        )
        return {**origin, "Authorization": "Bearer " + login.json()["token"]}

    def trades(signer, headers):
        return client.post("/device/trades", headers=headers, json={"user": signer.address})

    mine = session(alice)
    empty = trades(alice, mine).json()
    API.check("trades.post.response", empty)
    assert empty["trades"] == [] and empty["summary"]["win_rate_pct"] is None

    call = client.get("/calls", params={"status": "open"}).json()["calls"][0]
    closed = client.get("/calls", params={"status": "stopped"}).json()["calls"][0]
    client.post(f"/calls/{call['id']}/follow", json=alice.action(call["id"], "follow", 10))
    client.post(f"/calls/{call['id']}/fade", json=alice.action(call["id"], "fade", 5))
    client.post(f"/calls/{closed['id']}/follow", json=alice.action(closed["id"], "follow"))

    body = trades(alice, mine).json()
    API.check("trades.post.response", body)
    assert [t["status"] for t in body["trades"]] == ["rejected", "open", "open"]
    assert [t["action"] for t in body["trades"]] == ["follow", "fade", "follow"]
    summary = body["summary"]
    assert (summary["placed"], summary["open"], summary["closed"]) == (2, 2, 0)
    assert summary["at_stake_usd"] == 15
    assert summary["by_action"]["follow"]["placed"] == summary["by_action"]["fade"]["placed"] == 1
    assert body["curve"] == []

    # nobody else reads them: not without a session, not with another wallet's session
    assert (
        client.post("/device/trades", headers=origin, json={"user": alice.address}).status_code
        == 401
    )
    assert trades(alice, session(bob)).status_code == 401
    assert trades(bob, session(bob)).json()["trades"] == []


def test_follow_is_rejected_not_failed(client, alice):
    closed = client.get("/calls", params={"status": "stopped"}).json()["calls"][0]
    response = client.post(
        f"/calls/{closed['id']}/follow", json=alice.action(closed["id"], "follow")
    )
    assert response.status_code == 200
    API.check("call-action.post.response", response.json())
    assert response.json()["status"] == "rejected" and response.json()["order"] is None

    open_call = client.get("/calls", params={"status": "open"}).json()["calls"][0]
    too_big = client.post(
        f"/calls/{open_call['id']}/follow", json=alice.action(open_call["id"], "follow", 5000)
    )
    assert too_big.json()["status"] == "rejected" and "max bet" in too_big.json()["reason"]


def test_post_den(client, alice):
    response = client.post("/den", json=alice.den("chad", "Chad, is this the top?"))
    assert response.status_code == 200, response.text
    body = response.json()
    API.check("den.post.response", body)
    assert body["message"]["author"]["address"] == alice.address
    assert body["reply"]["author"]["label"] == "chad"
    latest = client.get("/den", params={"limit": 2}).json()["messages"]
    assert {m["id"] for m in latest} == {body["message"]["id"], body["reply"]["id"]}


# ---------------------------------------------------------------- errors


def test_error_bodies(client, alice, bob):
    def check(response, status, code):
        assert response.status_code == status, response.text
        API.check("error", response.json())
        assert response.json()["error"]["code"] == code

    check(client.get("/nope"), 404, "not_found")
    check(client.get("/calls", params={"limit": 0}), 422, "invalid_request")
    check(client.get("/calls", params={"cursor": "abc"}), 422, "invalid_request")
    check(client.get("/bots", params={"owner": "0x123"}), 422, "invalid_request")
    check(client.post("/den", json={"to": "chad"}), 422, "invalid_request")
    check(
        client.post("/calls/call_9999/follow", json=alice.action("call_9999", "follow")),
        404,
        "not_found",
    )
    check(client.post("/den", json=alice.den("nobody", "hello?")), 404, "not_found")
    check(client.post("/bots", json=alice.adopt("chad")), 409, "label_taken")
    check(client.post("/bots", json=alice.adopt("dave-1")), 409, "label_taken")

    assert client.post("/bots", json=alice.adopt("first-bot")).status_code == 200
    check(client.post("/bots", json=alice.adopt("second-bot")), 409, "bot_limit")
    check(
        client.post("/venues/derive", json=bob.link_derive("first-bot", WALLET, 1)),
        403,
        "not_owner",
    )
    check(client.post("/venues/derive", json=bob.link_derive("chad", WALLET, 1)), 403, "not_owner")
    check(
        client.post("/venues/binance", json=alice.link_binance("first-bot", "K" * 64, "S" * 64)),
        409,
        "venue_mismatch",
    )
    check(
        client.post("/bots", json=bob.adopt("tiny", bankroll_usd=10, max_bet_usd=20)),
        422,
        "invalid_request",
    )


def test_cors_allows_the_web_app_origin(client):
    response = client.options(
        "/den",
        headers={
            "Origin": "http://localhost:3000",
            "Access-Control-Request-Method": "POST",
            "Access-Control-Request-Headers": "content-type",
        },
    )
    assert response.status_code == 200
    assert response.headers["access-control-allow-origin"] == "http://localhost:3000"


# ---------------------------------------------------------------- options, own character, retire


def test_options_list_what_can_be_adopted():
    client = TestClient(create_app(Settings(_env_file=None, mock=True)))  # moon is retired
    body = client.get("/options").json()
    API.check("options.get.response", body)
    assert [persona["key"] for persona in body["personas"]] == [
        "train", "knife", "ath", "martingale", "waterfall"
    ]  # fmt: skip
    assert body["personas"][0] == {
        "key": "train", "name": "Choo-Choo Chad", "summary": "Buys whatever pumped the most today.",
    }  # fmt: skip
    assert {venue["venue"] for venue in body["venues"]} == {"derive", "binance"}
    assert body["limits"] == {
        "max_bots_per_user": 1, "display_name_max": 40, "voice_max": 280, "assets_max": 5,
    }  # fmt: skip
    signer = Signer(1)
    refused = client.post("/bots", json=signer.adopt("wanda", "moon"))
    assert refused.status_code == 422 and "retired" in refused.json()["error"]["message"]


def test_adopt_with_an_own_character_and_retire_it(client, alice, bob):
    own = {
        "display_name": "Wanda the Unbothered",
        "voice": "A retired opera singer who treats every dip as a standing ovation.",
        "assets": ["BTC", "ETH"],
    }
    adopted = client.post("/bots", json=alice.adopt("wagmi-wanda", "knife", "binance", **own))
    assert adopted.status_code == 200, adopted.text
    API.check("bots.post.response", adopted.json())
    bot = adopted.json()["bot"]
    assert {key: bot[key] for key in own} == own

    # The new fields are part of what the wallet signed.
    tampered = alice.adopt("other", "knife", "binance", voice="Calm.")
    tampered["voice"] = "Loud."
    assert client.post("/bots", json=tampered).status_code == 401
    unknown = bob.adopt("other", "knife", "binance", assets=["BTC", "NOPE"])
    assert client.post("/bots", json=unknown).status_code == 422

    stranger = client.post("/bots/wagmi-wanda/retire", json=bob.retire("wagmi-wanda"))
    assert (stranger.status_code, stranger.json()["error"]["code"]) == (403, "not_owner")
    house = client.post("/bots/chad/retire", json=alice.retire("chad"))
    assert house.status_code == 403
    wrong = client.post("/bots/wagmi-wanda/retire", json=alice.retire("chad"))
    assert wrong.status_code == 401  # signed for another bot

    retired = client.post("/bots/wagmi-wanda/retire", json=alice.retire("wagmi-wanda"))
    assert retired.status_code == 200, retired.text
    API.check("bots-retire.post.response", retired.json())
    assert retired.json()["grave"]["name"] == "wagmi-wanda.graveyard.degenbots.eth"
    assert client.get("/bots", params={"owner": alice.address}).json()["bots"] == []
    board = client.get("/leaderboard").json()
    API.check("leaderboard.get.response", board)
    assert board["graveyard"][0]["label"] == "wagmi-wanda"
    assert client.post("/bots", json=alice.adopt("wanda-two", "knife")).status_code == 200
