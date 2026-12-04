"""Without MOCK=1 nothing is faked: reads are empty and writes are not ready."""

from agents.tests.helpers import API


def test_health_reports_the_mode(client, live_client):
    assert client.get("/health").json() == {"status": "ok", "mock": True}
    live = live_client.get("/health").json()
    assert (live["status"], live["mock"]) == ("ok", False)
    assert "binance-perp" in live["sources"] and live["tasks"] == {}  # nothing started yet


def test_reads_are_empty_and_valid(live_client):
    bots = live_client.get("/bots").json()
    API.check("bots.get.response", bots)
    assert bots["bots"] == []

    calls = live_client.get("/calls").json()
    API.check("calls.get.response", calls)
    assert calls == {"calls": [], "next_cursor": None}

    den = live_client.get("/den").json()
    API.check("den.get.response", den)
    assert den == {"messages": [], "next_cursor": None}

    board = live_client.get("/leaderboard").json()
    API.check("leaderboard.get.response", board)
    assert board["king"] is None and board["ranking"] == [] and board["graveyard"] == []


def test_writes_are_not_ready(live_client, alice):
    response = live_client.post("/bots", json=alice.adopt("wagmi-wanda"))
    assert response.status_code == 503
    API.check("error", response.json())
    assert response.json()["error"]["code"] == "not_ready"

    response = live_client.post("/den", json=alice.den("chad", "anyone home?"))
    assert response.status_code == 404
    API.check("error", response.json())

    assert live_client.get("/a2a/chad/.well-known/agent-card.json").status_code == 404
