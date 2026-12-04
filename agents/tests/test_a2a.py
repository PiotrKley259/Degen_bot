"""The per-bot A2A endpoint follows protocol version 1.0 (JSON-RPC binding)."""

V1 = {"A2A-Version": "1.0"}


def rpc(method="SendMessage", text="Long ETH 3x at 1595. You in?", **message):
    return {
        "jsonrpc": "2.0",
        "id": 7,
        "method": method,
        "params": {
            "message": {
                "messageId": "m-1",
                "role": "ROLE_USER",
                "parts": [{"text": text}],
                **message,
            }
        },
    }


def test_agent_card(client):
    response = client.get("/a2a/tina/.well-known/agent-card.json")
    assert response.status_code == 200
    card = response.json()
    # Required fields of AgentCard in the A2A 1.0 definition.
    for required in (
        "name", "description", "supportedInterfaces", "version", "capabilities",
        "defaultInputModes", "defaultOutputModes", "skills",
    ):  # fmt: skip
        assert required in card
    assert card["name"] == "Top Signal Tina"
    assert card["supportedInterfaces"] == [
        {
            "url": "http://testserver/a2a/tina",
            "protocolBinding": "JSONRPC",
            "protocolVersion": "1.0",
        }
    ]
    for skill in card["skills"]:
        assert {"id", "name", "description", "tags"} <= set(skill)


def test_agent_card_uses_the_public_url(make_client):
    client = make_client(mock=True, public_base_url="https://api.degenbot.example/")
    card = client.get("/a2a/chad/.well-known/agent-card.json").json()
    assert card["supportedInterfaces"][0]["url"] == "https://api.degenbot.example/a2a/chad"


def test_send_message_gets_a_message_back(client):
    body = client.post("/a2a/chad", json=rpc(contextId="ctx-1"), headers=V1).json()
    assert body["jsonrpc"] == "2.0" and body["id"] == 7 and "error" not in body
    message = body["result"]["message"]
    assert message["role"] == "ROLE_AGENT"
    assert message["contextId"] == "ctx-1"
    assert message["messageId"]
    assert message["parts"][0]["text"]
    assert message["metadata"]["from"] == "chad"


def test_version_is_required(client):
    missing = client.post("/a2a/chad", json=rpc()).json()
    assert missing["error"]["code"] == -32009
    old = client.post("/a2a/chad", json=rpc(), headers={"A2A-Version": "0.3"}).json()
    assert old["error"]["code"] == -32009
    by_query = client.post("/a2a/chad?A2A-Version=1.0", json=rpc()).json()
    assert "result" in by_query


def test_json_rpc_errors(client):
    def code(**kwargs):
        return client.post("/a2a/chad", headers=V1, **kwargs).json()["error"]["code"]

    assert code(content="{not json") == -32700
    assert code(json=[1, 2]) == -32600
    assert code(json={"id": 1, "method": "SendMessage"}) == -32600
    assert code(json=rpc(method="DoMyTaxes")) == -32601
    assert code(json=rpc(method="GetTask")) == -32004
    assert code(json=rpc(text="   ")) == -32602
    assert code(json=rpc(role="ROLE_AGENT")) == -32602
    assert code(json={"jsonrpc": "2.0", "id": 1, "method": "SendMessage", "params": {}}) == -32602


def test_unknown_bot_is_404(client):
    assert client.get("/a2a/nobody/.well-known/agent-card.json").status_code == 404
    response = client.post("/a2a/nobody", json=rpc(), headers=V1)
    assert response.status_code == 404
    assert response.json()["error"]["code"] == "not_found"
