"""Wallet-authorized web sessions for testnet bot actions."""

import hashlib
import secrets
import time
from datetime import UTC, datetime
from typing import Annotated
from urllib.parse import urlsplit
from uuid import UUID

from eth_account import Account
from eth_account.messages import encode_defunct
from eth_utils import to_checksum_address
from fastapi import APIRouter, Depends, Header, Path, Request
from fastapi.responses import JSONResponse

from agents.api.auth import cents
from agents.api.errors import ApiError
from agents.api.models import (
    LABEL_PATTERN,
    Action,
    Address,
    AdoptData,
    AdoptResponse,
    BinanceAccountData,
    BinanceAccountResponse,
    CallActionData,
    CallActionResponse,
    DenPostData,
    DenPostResponse,
    LinkBinanceData,
    LinkDeriveData,
    Model,
    RetireData,
    RetireResponse,
    Signature,
    TradesResponse,
    VenueLink,
)
from agents.api.routes import BackendDep
from agents.db import Store

WEEK = 7 * 24 * 60 * 60
CHALLENGE_TTL = 300


class Owner(Model):
    user: Address


class Challenge(Owner):
    manage_bots: bool = False


class Login(Owner):
    signature: Signature


def allowed_origin(request: Request) -> str:
    origin = request.headers.get("origin", "")
    if origin not in request.app.state.settings.cors_origin_list:
        raise ApiError(403, "invalid_origin", "This web origin is not enabled for device sessions.")
    parsed = urlsplit(origin)
    local = parsed.scheme == "http" and parsed.hostname in {"localhost", "127.0.0.1", "::1"}
    if not parsed.hostname or not (local or parsed.scheme == "https"):
        raise ApiError(403, "invalid_origin", "Remember this device requires a trusted web origin.")
    return origin


router = APIRouter(prefix="/device", dependencies=[Depends(allowed_origin)], tags=["devices"])


def store(request: Request) -> Store:
    return request.app.state.device_store


Db = Annotated[Store, Depends(store)]
Origin = Annotated[str, Depends(allowed_origin)]


def digest(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def credential(request: Request) -> str:
    scheme, _, value = request.headers.get("authorization", "").partition(" ")
    if scheme.lower() != "bearer" or len(value) != 64:
        raise expired()
    return digest(value)


Credential = Annotated[str, Depends(credential)]


def expired() -> ApiError:
    return ApiError(401, "device_expired", "This session ended. Remember this device again.")


def iso(timestamp: int) -> str:
    return datetime.fromtimestamp(timestamp, UTC).strftime("%Y-%m-%dT%H:%M:%SZ")


def message(origin: str, owner: str, nonce: str, issued: int, manage_bots: bool) -> str:
    statement = (
        "Remember this device for 7 days to post in the Den and manually follow "
        "or fade testnet calls within your bot limits."
    )
    if manage_bots:
        statement += (
            " Also allow adopting and retiring bots and managing Derive testnet and Binance "
            "Demo connections, including saving, using and forgetting account credentials."
        )
    return (
        f"{urlsplit(origin).netloc} wants you to sign in with your Ethereum account:\n"
        f"{owner}\n\n{statement}\n\n"
        f"URI: {origin}\nVersion: 1\nChain ID: 11155111\nNonce: {nonce}\n"
        f"Issued At: {iso(issued)}\nExpiration Time: {iso(issued + WEEK)}"
    )


def private_response(**values) -> JSONResponse:
    return JSONResponse(values, headers={"Cache-Control": "no-store"})


@router.post("/challenge")
async def challenge(req: Challenge, db: Db, origin: Origin) -> JSONResponse:
    now = int(time.time())
    owner = to_checksum_address(req.user)
    token = secrets.token_hex(32)
    nonce = digest(token)
    db.execute("DELETE FROM device_sessions WHERE expires <= ?", (now,))
    db.execute(
        "INSERT INTO device_sessions(digest,owner,origin,issued,expires,manage_bots) "
        "VALUES(?,?,?,?,?,?)",
        (nonce, owner, origin, now, now + CHALLENGE_TTL, req.manage_bots),
    )
    return private_response(
        token=token, message=message(origin, owner, nonce, now, req.manage_bots)
    )


@router.post("/login")
async def login(
    req: Login,
    db: Db,
    origin: Origin,
    key: Credential,
    previous: Annotated[str | None, Header(alias="X-Previous-Device")] = None,
) -> JSONResponse:
    owner = to_checksum_address(req.user)
    row = db.one(
        "SELECT issued,manage_bots FROM device_sessions WHERE digest=? AND owner=? AND origin=? "
        "AND active=0 AND expires>?",
        (key, owner, origin, int(time.time())),
    )
    if row is None:
        raise expired()
    signed = encode_defunct(text=message(origin, owner, key, row["issued"], row["manage_bots"]))
    try:
        recovered = Account.recover_message(signed, signature=req.signature)
    except Exception:  # eth-account can also raise eth_keys.BadSignature for malformed input
        recovered = None
    if recovered != owner:
        raise ApiError(401, "bad_signature", "The sign-in must be signed by the connected wallet.")
    token = secrets.token_hex(32)
    expires = row["issued"] + WEEK
    with db.transaction():
        changed = db.execute(
            "UPDATE device_sessions SET digest=?, expires=?, active=1 "
            "WHERE digest=? AND active=0 AND expires>?",
            (digest(token), expires, key, int(time.time())),
        )
        if not changed.rowcount:
            raise expired()
        if previous and len(previous) == 64:
            db.execute(
                "DELETE FROM device_sessions WHERE digest=? AND owner=? AND origin=? AND active=1",
                (digest(previous), owner, origin),
            )
    return private_response(token=token, expires=expires, manage_bots=bool(row["manage_bots"]))


def active(db: Store, origin: str, key: str, user: str):
    row = db.one(
        "SELECT expires,manage_bots FROM device_sessions WHERE digest=? AND owner=? AND origin=? "
        "AND active=1 AND expires>?",
        (key, to_checksum_address(user), origin, int(time.time())),
    )
    if row is None:
        raise expired()
    return row


@router.post("/status")
async def status(req: Owner, db: Db, origin: Origin, key: Credential) -> JSONResponse:
    row = active(db, origin, key, req.user)
    return private_response(expires=row["expires"], manage_bots=bool(row["manage_bots"]))


@router.post("/logout")
async def logout(req: Owner, db: Db, origin: Origin, key: Credential) -> JSONResponse:
    db.execute(
        "DELETE FROM device_sessions WHERE digest=? AND owner=? AND origin=?",
        (key, to_checksum_address(req.user), origin),
    )
    return private_response(revoked=True)


@router.post("/trades", response_model=TradesResponse)
async def trades(
    req: Owner, db: Db, origin: Origin, key: Credential, backend: BackendDep
) -> JSONResponse:
    """The wallet's own trades and performance. A read: it claims no request id."""
    active(db, origin, key, req.user)
    result = await backend.trades(req.user)
    return private_response(**result.model_dump(mode="json"))


def consume(
    db: Store, origin: str, key: str, owner: str, request_id: UUID, *, management: bool = False
) -> None:
    # One SQL statement checks current authority and claims this click across workers.
    inserted = db.execute(
        "INSERT OR IGNORE INTO device_actions(session, request_id) SELECT digest, ? "
        "FROM device_sessions WHERE digest=? AND owner=? AND origin=? AND active=1 AND expires>? "
        "AND manage_bots>=?",
        (str(request_id), key, to_checksum_address(owner), origin, int(time.time()), management),
    )
    if not inserted.rowcount:
        row = active(db, origin, key, owner)
        if management and not row["manage_bots"]:
            raise ApiError(403, "device_scope", "Sign in again to manage bots on this device.")
        raise ApiError(409, "replayed_action", "This action has already been submitted.")


RequestId = Annotated[UUID, Header(alias="X-Request-Id")]


@router.post("/den")
async def post_den(
    req: DenPostData,
    db: Db,
    origin: Origin,
    key: Credential,
    request_id: RequestId,
    backend: BackendDep,
) -> DenPostResponse:
    consume(db, origin, key, req.user, request_id)
    return await backend.post_den(req)


@router.post("/calls/{call_id}/{action}")
async def act(
    call_id: str,
    action: Action,
    req: CallActionData,
    db: Db,
    origin: Origin,
    key: Credential,
    request_id: RequestId,
    backend: BackendDep,
) -> CallActionResponse:
    if req.amount_usd is not None:
        cents(req.amount_usd)
    consume(db, origin, key, req.user, request_id)
    return await backend.act_on_call(call_id, action, req)


@router.post("/bots")
async def adopt(
    req: AdoptData,
    db: Db,
    origin: Origin,
    key: Credential,
    request_id: RequestId,
    backend: BackendDep,
) -> AdoptResponse:
    cents(req.limits.bankroll_usd)
    cents(req.limits.max_bet_usd)
    consume(db, origin, key, req.user, request_id, management=True)
    return await backend.adopt(req)


@router.post("/bots/{label}/retire")
async def retire(
    label: Annotated[str, Path(pattern=LABEL_PATTERN)],
    req: RetireData,
    db: Db,
    origin: Origin,
    key: Credential,
    request_id: RequestId,
    backend: BackendDep,
) -> RetireResponse:
    consume(db, origin, key, req.user, request_id, management=True)
    return await backend.retire(label, req)


@router.post("/venues/derive")
async def link_derive(
    req: LinkDeriveData,
    db: Db,
    origin: Origin,
    key: Credential,
    request_id: RequestId,
    backend: BackendDep,
) -> VenueLink:
    consume(db, origin, key, req.user, request_id, management=True)
    return await backend.link_derive(req)


@router.post("/venues/binance")
async def link_binance(
    req: LinkBinanceData,
    db: Db,
    origin: Origin,
    key: Credential,
    request_id: RequestId,
    backend: BackendDep,
) -> VenueLink:
    consume(db, origin, key, req.user, request_id, management=True)
    return await backend.link_binance(req)


@router.post("/venues/binance/account")
async def binance_account(
    req: BinanceAccountData,
    request: Request,
    db: Db,
    origin: Origin,
    key: Credential,
    request_id: RequestId,
) -> BinanceAccountResponse:
    consume(db, origin, key, req.user, request_id, management=True)
    runtime = request.app.state.runtime
    if runtime is None:
        raise ApiError(503, "not_ready", "Connect to the testnet backend to manage a Demo account.")
    return await runtime.trader.manage_binance_account(req)
