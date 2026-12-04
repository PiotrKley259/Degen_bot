"""Signed writes: EIP-712 verification as specified in shared/api/signing.md."""

import json
import math
import time
from collections.abc import Callable
from typing import Any

from eth_account import Account
from eth_account.messages import SignableMessage, encode_typed_data

from agents.api.errors import ApiError
from agents.api.models import (
    Action,
    AdoptRequest,
    Auth,
    CallActionRequest,
    DenPostRequest,
    LinkBinanceRequest,
    LinkDeriveRequest,
    RetireRequest,
)

DOMAIN = {"name": "DegenBot", "version": "1", "chainId": 11155111}
DOMAIN_TYPE = [
    {"name": "name", "type": "string"},
    {"name": "version", "type": "string"},
    {"name": "chainId", "type": "uint256"},
]
TYPES: dict[str, list[dict[str, str]]] = {
    "Adopt": [
        {"name": "label", "type": "string"},
        {"name": "persona", "type": "string"},
        {"name": "venue", "type": "string"},
        {"name": "bankrollCents", "type": "uint256"},
        {"name": "maxBetCents", "type": "uint256"},
        {"name": "mode", "type": "string"},
        {"name": "issuedAt", "type": "uint256"},
    ],
    "AdoptCustom": [
        {"name": "label", "type": "string"},
        {"name": "persona", "type": "string"},
        {"name": "venue", "type": "string"},
        {"name": "bankrollCents", "type": "uint256"},
        {"name": "maxBetCents", "type": "uint256"},
        {"name": "mode", "type": "string"},
        {"name": "displayName", "type": "string"},
        {"name": "voice", "type": "string"},
        {"name": "assets", "type": "string"},
        {"name": "issuedAt", "type": "uint256"},
    ],
    "Retire": [
        {"name": "label", "type": "string"},
        {"name": "issuedAt", "type": "uint256"},
    ],
    "LinkDerive": [
        {"name": "bot", "type": "string"},
        {"name": "wallet", "type": "address"},
        {"name": "subaccountId", "type": "uint256"},
        {"name": "issuedAt", "type": "uint256"},
    ],
    "BinanceAccount": [
        {"name": "bot", "type": "string"},
        {"name": "operation", "type": "string"},
        {"name": "apiKey", "type": "string"},
        {"name": "issuedAt", "type": "uint256"},
    ],
    "LinkBinance": [
        {"name": "bot", "type": "string"},
        {"name": "apiKey", "type": "string"},
        {"name": "issuedAt", "type": "uint256"},
    ],
    "CallAction": [
        {"name": "callId", "type": "string"},
        {"name": "action", "type": "string"},
        {"name": "amountCents", "type": "uint256"},
        {"name": "issuedAt", "type": "uint256"},
    ],
    "DenPost": [
        {"name": "to", "type": "string"},
        {"name": "text", "type": "string"},
        {"name": "issuedAt", "type": "uint256"},
    ],
}

MAX_AGE_SECONDS = 300
MAX_SKEW_SECONDS = 60


def cents(usd: float) -> int:
    """Dollars to whole cents, the way signing.md defines it for both languages."""
    scaled = usd * 100
    value = math.floor(scaled + 0.5)
    if abs(scaled - value) > 1e-6:
        raise ApiError(422, "invalid_request", "Amounts may have at most two decimals.")
    return value


def signable(primary_type: str, message: dict[str, Any]) -> SignableMessage:
    return encode_typed_data(
        full_message={
            "types": {"EIP712Domain": DOMAIN_TYPE, primary_type: TYPES[primary_type]},
            "primaryType": primary_type,
            "domain": DOMAIN,
            "message": message,
        }
    )


# ---------------------------------------------------------------- body to struct


def adopt_message(req: AdoptRequest) -> tuple[str, dict[str, Any]]:
    """The struct an adoption is signed as: Adopt, or AdoptCustom when the owner wrote a
    name, a character or a list of assets, so that the wallet shows those too."""
    message = {
        "label": req.label,
        "persona": req.persona,
        "venue": req.venue,
        "bankrollCents": cents(req.limits.bankroll_usd),
        "maxBetCents": cents(req.limits.max_bet_usd),
        "mode": req.limits.mode,
    }
    if req.display_name is None and req.voice is None and req.assets is None:
        return "Adopt", {**message, "issuedAt": req.auth.issued_at}
    return "AdoptCustom", {
        **message,
        "displayName": req.display_name or "",
        "voice": req.voice or "",
        "assets": ",".join(req.assets or []),
        "issuedAt": req.auth.issued_at,
    }


def retire_message(label: str, req: RetireRequest) -> dict[str, Any]:
    return {"label": label, "issuedAt": req.auth.issued_at}


def link_derive_message(req: LinkDeriveRequest) -> dict[str, Any]:
    return {
        "bot": req.bot,
        "wallet": req.wallet,
        "subaccountId": req.subaccount_id,
        "issuedAt": req.auth.issued_at,
    }


def link_binance_message(req: LinkBinanceRequest) -> dict[str, Any]:
    return {"bot": req.bot, "apiKey": req.api_key, "issuedAt": req.auth.issued_at}


def call_action_message(call_id: str, action: Action, req: CallActionRequest) -> dict[str, Any]:
    return {
        "callId": call_id,
        "action": action,
        "amountCents": 0 if req.amount_usd is None else cents(req.amount_usd),
        "issuedAt": req.auth.issued_at,
    }


def den_post_message(req: DenPostRequest) -> dict[str, Any]:
    return {"to": req.to, "text": req.text, "issuedAt": req.auth.issued_at}


# ---------------------------------------------------------------- verification


class SignatureVerifier:
    """Checks signer, freshness and one-time use of a signed action.

    The replay memory lives in this process. It is keyed by the signed content,
    not by the signature bytes, so a re-encoded signature of the same action is
    refused too.
    """

    def __init__(self, clock: Callable[[], float] = time.time) -> None:
        self._clock = clock
        self._seen: dict[str, float] = {}

    def verify(self, primary_type: str, message: dict[str, Any], user: str, auth: Auth) -> None:
        now = self._clock()
        if auth.issued_at < now - MAX_AGE_SECONDS or auth.issued_at > now + MAX_SKEW_SECONDS:
            raise ApiError(
                401, "expired_signature", "The signature is too old or dated in the future."
            )
        try:
            recovered = Account.recover_message(
                signable(primary_type, message), signature=auth.signature
            )
        except Exception as exc:  # malformed signature or message
            raise ApiError(401, "bad_signature", "The signature could not be verified.") from exc
        if recovered.lower() != user.lower():
            raise ApiError(401, "bad_signature", "The signature was not made by the user address.")

        for key in [k for k, expires in self._seen.items() if expires < now]:
            del self._seen[key]
        key = json.dumps([user.lower(), primary_type, message], sort_keys=True)
        if key in self._seen:
            raise ApiError(401, "replayed_signature", "This signed action was already used.")
        self._seen[key] = auth.issued_at + MAX_AGE_SECONDS + MAX_SKEW_SECONDS
