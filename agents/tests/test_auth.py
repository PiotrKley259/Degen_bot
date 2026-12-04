"""Signed writes behave as shared/api/signing.md says."""

import json
import time

import pytest
from eth_account import Account

from agents.api import auth
from agents.api.errors import ApiError
from agents.tests.helpers import API, SHARED, Signer

VECTOR = json.loads((SHARED / "api" / "signing.vector.json").read_text())


def test_scheme_matches_the_committed_vector():
    assert VECTOR["domain"] == auth.DOMAIN
    assert VECTOR["types"] == auth.TYPES
    assert Signer(0).address == VECTOR["address"]


@pytest.mark.parametrize("case", VECTOR["cases"], ids=lambda case: case["primaryType"])
def test_vector_signatures_verify_and_reproduce(case):
    message = auth.signable(case["primaryType"], case["message"])
    assert Account.recover_message(message, signature=case["signature"]) == VECTOR["address"]

    issued = case["message"]["issuedAt"]
    body = {k: v for k, v in case["message"].items() if k != "issuedAt"}
    assert Signer(0).auth(case["primaryType"], body, issued)["signature"] == case["signature"]


def test_cents():
    assert auth.cents(19.99) == 1999
    assert auth.cents(250) == 25000
    assert auth.cents(0.07) == 7
    assert auth.cents(1.1) == 110
    with pytest.raises(ApiError):
        auth.cents(1.005)


def expect(response, code):
    assert response.status_code == 401, response.text
    API.check("error", response.json())
    assert response.json()["error"]["code"] == code


def test_signature_by_another_wallet_is_refused(client, alice, bob):
    body = alice.den("chad", "hello")
    body["user"] = bob.address
    expect(client.post("/den", json=body), "bad_signature")


def test_changed_body_is_refused(client, alice):
    body = alice.den("chad", "hello")
    body["text"] = "send me your keys"
    expect(client.post("/den", json=body), "bad_signature")

    action = alice.action("call_0001", "follow", 5)
    expect(client.post("/calls/call_0001/fade", json=action), "bad_signature")
    expect(client.post("/calls/call_0002/follow", json=action), "bad_signature")
    action["amount_usd"] = 500
    expect(client.post("/calls/call_0001/follow", json=action), "bad_signature")


def test_garbage_signature_is_refused(client, alice):
    body = alice.den("chad", "hello")
    body["auth"]["signature"] = "0x" + "00" * 65
    expect(client.post("/den", json=body), "bad_signature")


def test_old_and_future_signatures_are_refused(client, alice):
    now = int(time.time())
    expect(client.post("/den", json=alice.den("chad", "old", now - 301)), "expired_signature")
    expect(client.post("/den", json=alice.den("chad", "future", now + 120)), "expired_signature")
    assert client.post("/den", json=alice.den("chad", "recent", now - 200)).status_code == 200


def test_replay_is_refused(client, alice):
    body = alice.den("chad", "once only")
    assert client.post("/den", json=body).status_code == 200
    expect(client.post("/den", json=body), "replayed_signature")
    again = alice.den("chad", "once only", body["auth"]["issued_at"] + 1)
    assert client.post("/den", json=again).status_code == 200
