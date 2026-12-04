"""One A2A endpoint per bot, protocol version 1.0, JSON-RPC binding.

Spec: https://a2a-protocol.org/latest/specification/ (read 2026-12-04).

- GET  /a2a/{label}/.well-known/agent-card.json   the bot's Agent Card
- POST /a2a/{label}                               JSON-RPC 2.0, method SendMessage

A bot answers a message with a message, never with a task, so the task
methods exist in the protocol but are not supported here.
"""

import json
import uuid
from typing import Any

from fastapi import APIRouter, Request
from fastapi.responses import JSONResponse

from agents.api.errors import ApiError, not_found
from agents.api.models import Bot
from agents.backend.base import Backend

router = APIRouter(prefix="/a2a", tags=["a2a"])

PROTOCOL_VERSION = "1.0"
UNSUPPORTED_METHODS = {
    "SendStreamingMessage",
    "GetTask",
    "ListTasks",
    "CancelTask",
    "SubscribeToTask",
    "CreateTaskPushNotificationConfig",
    "GetTaskPushNotificationConfig",
    "ListTaskPushNotificationConfigs",
    "DeleteTaskPushNotificationConfig",
    "GetExtendedAgentCard",
}

# JSON-RPC and A2A error codes (spec sections 5.4 and 9.5).
PARSE_ERROR = (-32700, "Invalid JSON payload")
INVALID_REQUEST = (-32600, "Request payload validation error")
METHOD_NOT_FOUND = (-32601, "Method not found")
INVALID_PARAMS = (-32602, "Invalid parameters")
UNSUPPORTED_OPERATION = (-32004, "This operation is not supported")
VERSION_NOT_SUPPORTED = (-32009, f"Only A2A version {PROTOCOL_VERSION} is supported")


def _base_url(request: Request) -> str:
    configured = request.app.state.settings.public_base_url
    return (configured or str(request.base_url)).rstrip("/")


async def _bot(request: Request, label: str) -> Bot:
    backend: Backend = request.app.state.backend
    bot = await backend.get_bot(label)
    if bot is None or bot.status != "alive":
        raise not_found(f"No bot named {label}.")
    return bot


def agent_card(bot: Bot, base_url: str) -> dict[str, Any]:
    return {
        "name": bot.display_name,
        "description": (
            f"{bot.display_name} ({bot.name}) is a DegenBot trading agent with the "
            f"'{bot.persona}' personality, trading on {bot.venue} testnet. Send it a trade "
            "idea or a question and it answers in its own voice. Nothing it says is "
            "financial advice."
        ),
        "supportedInterfaces": [
            {
                "url": f"{base_url}/a2a/{bot.label}",
                "protocolBinding": "JSONRPC",
                "protocolVersion": PROTOCOL_VERSION,
            }
        ],
        "version": "0.1.0",
        "capabilities": {"streaming": False, "pushNotifications": False},
        "defaultInputModes": ["text/plain"],
        "defaultOutputModes": ["text/plain"],
        "skills": [
            {
                "id": "react-to-pitch",
                "name": "React to a trade pitch",
                "description": "Tell the bot about a trade idea; it copies, fades or mocks it.",
                "tags": ["trading", "crypto", "banter"],
                "examples": ["Long ETH 3x at 1595, target 1690, stop 1560. You in?"],
            },
            {
                "id": "chat",
                "name": "Chat",
                "description": "Ask the bot what it is doing and why.",
                "tags": ["chat"],
                "examples": ["What are you holding right now?"],
            },
        ],
    }


@router.get("/{label}/.well-known/agent-card.json")
async def get_agent_card(label: str, request: Request) -> JSONResponse:
    bot = await _bot(request, label)
    return JSONResponse(
        agent_card(bot, _base_url(request)), headers={"Cache-Control": "public, max-age=300"}
    )


def _rpc_error(request_id: Any, error: tuple[int, str], detail: str | None = None) -> JSONResponse:
    code, message = error
    body: dict[str, Any] = {"code": code, "message": message}
    if detail:
        body["data"] = [
            {
                "@type": "type.googleapis.com/google.rpc.ErrorInfo",
                "reason": detail,
                "domain": "a2a-protocol.org",
            }
        ]
    return JSONResponse({"jsonrpc": "2.0", "id": request_id, "error": body})


def _text_of(message: Any) -> str | None:
    """The text of a valid A2A Message, or None if it is not one we can answer."""
    if not isinstance(message, dict):
        return None
    if not isinstance(message.get("messageId"), str) or not message["messageId"]:
        return None
    if message.get("role") != "ROLE_USER":
        return None
    parts = message.get("parts")
    if not isinstance(parts, list) or not parts:
        return None
    texts = [part["text"] for part in parts if isinstance(part, dict) and "text" in part]
    if not texts or not all(isinstance(text, str) for text in texts):
        return None
    return "\n".join(texts).strip() or None


@router.post("/{label}")
async def json_rpc(label: str, request: Request) -> JSONResponse:
    bot = await _bot(request, label)
    try:
        payload = json.loads(await request.body())
    except ValueError:
        return _rpc_error(None, PARSE_ERROR)
    if not isinstance(payload, dict):
        return _rpc_error(None, INVALID_REQUEST)
    request_id = payload.get("id")
    method = payload.get("method")
    if payload.get("jsonrpc") != "2.0" or not isinstance(method, str):
        return _rpc_error(request_id, INVALID_REQUEST)

    # An empty version means 0.3 (spec section 3.6.2), which this server does not speak.
    version = request.headers.get("A2A-Version") or request.query_params.get("A2A-Version")
    if version != PROTOCOL_VERSION:
        return _rpc_error(request_id, VERSION_NOT_SUPPORTED, "VERSION_NOT_SUPPORTED")

    if method in UNSUPPORTED_METHODS:
        return _rpc_error(request_id, UNSUPPORTED_OPERATION, "UNSUPPORTED_OPERATION")
    if method != "SendMessage":
        return _rpc_error(request_id, METHOD_NOT_FOUND)

    params = payload.get("params")
    message = params.get("message") if isinstance(params, dict) else None
    text = _text_of(message)
    if text is None:
        return _rpc_error(request_id, INVALID_PARAMS, "MESSAGE_NEEDS_ID_USER_ROLE_AND_TEXT")

    metadata = message.get("metadata") if isinstance(message.get("metadata"), dict) else {}
    sender = metadata.get("from") if isinstance(metadata.get("from"), str) else None
    backend: Backend = request.app.state.backend
    try:
        reply = await backend.a2a_reply(bot.label, text, sender, metadata)
    except ApiError as exc:
        return _rpc_error(request_id, (-32603, "Internal error"), exc.code.upper())

    return JSONResponse(
        {
            "jsonrpc": "2.0",
            "id": request_id,
            "result": {
                "message": {
                    "messageId": str(uuid.uuid4()),
                    "contextId": message.get("contextId") or str(uuid.uuid4()),
                    "role": "ROLE_AGENT",
                    "parts": [{"text": reply}],
                    "metadata": {"from": bot.label, "name": bot.name},
                }
            },
        }
    )
