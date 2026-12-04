"""Exercise wallet sign-in and the scoped session through the HTTP routes."""

from uuid import uuid4

from eth_account.messages import encode_defunct

from agents.api import devices

ORIGIN = {"Origin": "http://localhost:3000"}


def start(client, signer):
    result = client.post("/device/challenge", headers=ORIGIN, json={"user": signer.address})
    assert result.status_code == 200
    challenge = result.json()
    assert signer.address in challenge["message"]
    signed = signer._account.sign_message(encode_defunct(text=challenge["message"]))
    headers = {**ORIGIN, "Authorization": "Bearer " + challenge["token"]}
    body = {"user": signer.address, "signature": "0x" + signed.signature.hex().removeprefix("0x")}
    return headers, body


def test_device_lifecycle(client, alice, bob):
    pending, signed = start(client, alice)
    user = {"user": alice.address}
    assert client.post("/device/status", headers=pending, json=user).status_code == 401
    login = client.post("/device/login", headers=pending, json=signed)
    assert login.status_code == 200
    assert client.post("/device/login", headers=pending, json=signed).status_code == 401
    headers = {**ORIGIN, "Authorization": "Bearer " + login.json()["token"]}
    assert client.post("/device/status", headers=headers, json=user).status_code == 200
    assert (
        client.post("/device/status", headers=headers, json={"user": bob.address}).status_code
        == 401
    )
    den = {**user, "to": "chad", "text": "Hello"}
    headers["X-Request-Id"] = str(uuid4())
    assert client.post("/device/den", headers=headers, json=den).status_code == 200
    assert client.post("/device/den", headers=headers, json=den).status_code == 409
    for action in ("follow", "fade"):
        headers["X-Request-Id"] = str(uuid4())
        path = "/device/calls/call_0001/" + action
        result = client.post(path, headers=headers, json={**user, "amount_usd": 1})
        assert result.status_code == 200, result.text
        assert client.post(path, headers=headers, json=user).status_code == 409
    assert client.post("/device/bots", headers=headers, json=user).status_code == 404
    for path, body in [
        ("/bots", alice.adopt("device")),
        ("/venues/derive", alice.link_derive("chad", alice.address, 1)),
    ]:
        del body["auth"]
        assert client.post(path, headers=headers, json=body).status_code == 422
    assert client.post("/device/logout", headers=headers, json=user).status_code == 200
    headers["X-Request-Id"] = str(uuid4())
    assert client.post("/device/den", headers=headers, json=den).status_code == 401
    assert client.post("/den", json=alice.den("chad", "Wallet fallback")).status_code == 200


def test_device_origin_signature_and_expiry(client, alice, bob, monkeypatch):
    user = {"user": alice.address}
    bad = {"Origin": "https://untrusted.example"}
    assert client.post("/device/challenge", headers=bad, json=user).status_code == 403
    pending, signed = start(client, alice)
    other, other_signed = start(client, alice)
    assert client.post("/device/login", headers=other, json=signed).status_code == 401
    assert client.post("/device/login", headers=pending | bad, json=signed).status_code == 403
    wrong = {**signed, "user": bob.address}
    assert client.post("/device/login", headers=pending, json=wrong).status_code == 401
    now = devices.time.time()
    login = client.post("/device/login", headers=pending, json=signed).json()
    monkeypatch.setattr(devices.time, "time", lambda: now + devices.CHALLENGE_TTL + 1)
    assert client.post("/device/login", headers=other, json=other_signed).status_code == 401
    monkeypatch.setattr(devices.time, "time", lambda: now + devices.WEEK + 1)
    headers = {**ORIGIN, "Authorization": "Bearer " + login["token"]}
    assert client.post("/device/status", headers=headers, json=user).status_code == 401
