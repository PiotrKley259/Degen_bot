"""The REST endpoints of the backend API (CLAUDE.md, shared/README.md)."""

from typing import Annotated

from fastapi import APIRouter, Depends, Path, Query, Request
from fastapi.responses import JSONResponse

from agents.api import auth
from agents.api.auth import SignatureVerifier
from agents.api.errors import ApiError
from agents.api.models import (
    ADDRESS_PATTERN,
    LABEL_PATTERN,
    Action,
    AdoptRequest,
    AdoptResponse,
    BetsResponse,
    BinanceAccountRequest,
    BinanceAccountResponse,
    BotsResponse,
    CallActionRequest,
    CallActionResponse,
    CallsResponse,
    CallStatus,
    DenPostRequest,
    DenPostResponse,
    DenResponse,
    LeaderboardResponse,
    LinkBinanceRequest,
    LinkDeriveRequest,
    OptionsResponse,
    RetireRequest,
    RetireResponse,
    VenueLink,
)
from agents.backend.base import Backend

router = APIRouter()


def get_backend(request: Request) -> Backend:
    return request.app.state.backend


def get_verifier(request: Request) -> SignatureVerifier:
    return request.app.state.verifier


BackendDep = Annotated[Backend, Depends(get_backend)]
VerifierDep = Annotated[SignatureVerifier, Depends(get_verifier)]
LabelQuery = Annotated[str | None, Query(pattern=LABEL_PATTERN)]
CursorQuery = Annotated[str | None, Query(max_length=64)]


@router.get("/health", tags=["service"])
async def health(request: Request) -> JSONResponse:
    """Liveness plus, in live mode, the state of every background task and data source.

    Answers 503 when a background task has died, so a health check can restart the
    service. A data source that is failing is reported but is not a reason to restart.
    """
    body: dict = {"status": "ok", "mock": request.app.state.settings.mock}
    runtime = request.app.state.runtime
    if runtime is not None:
        body.update(runtime.health())
        if not all(body["tasks"].values()):
            body["status"] = "degraded"
    return JSONResponse(body, status_code=200 if body["status"] == "ok" else 503)


# ---------------------------------------------------------------- bots


@router.get("/bots", response_model=BotsResponse, tags=["bots"])
async def list_bots(
    backend: BackendDep,
    owner: Annotated[str | None, Query(pattern=ADDRESS_PATTERN)] = None,
) -> BotsResponse:
    return await backend.list_bots(owner)


@router.post("/bots", response_model=AdoptResponse, tags=["bots"])
async def adopt(req: AdoptRequest, backend: BackendDep, verifier: VerifierDep) -> AdoptResponse:
    primary_type, message = auth.adopt_message(req)
    verifier.verify(primary_type, message, req.user, req.auth)
    return await backend.adopt(req)


@router.post("/bots/{label}/retire", response_model=RetireResponse, tags=["bots"])
async def retire(
    label: Annotated[str, Path(pattern=LABEL_PATTERN)],
    req: RetireRequest,
    backend: BackendDep,
    verifier: VerifierDep,
) -> RetireResponse:
    """The owner sends their own bot to the graveyard."""
    verifier.verify("Retire", auth.retire_message(label, req), req.user, req.auth)
    return await backend.retire(label, req)


@router.get("/options", response_model=OptionsResponse, tags=["bots"])
async def options(backend: BackendDep) -> OptionsResponse:
    """What the adopt form may offer: personalities, assets per venue and the caps."""
    return await backend.options()


@router.get("/leaderboard", response_model=LeaderboardResponse, tags=["bots"])
async def leaderboard(backend: BackendDep) -> LeaderboardResponse:
    return await backend.leaderboard()


@router.get("/bets", response_model=BetsResponse, tags=["bots"])
async def list_bets(
    backend: BackendDep,
    bot: LabelQuery = None,
    call_id: Annotated[str | None, Query(max_length=128)] = None,
    limit: Annotated[int, Query(ge=1, le=200)] = 100,
) -> BetsResponse:
    return await backend.list_bets(bot, call_id, limit)


# ---------------------------------------------------------------- calls


@router.get("/calls", response_model=CallsResponse, tags=["calls"])
async def list_calls(
    backend: BackendDep,
    bot: LabelQuery = None,
    status: CallStatus | None = None,
    limit: Annotated[int, Query(ge=1, le=100)] = 20,
    cursor: CursorQuery = None,
) -> CallsResponse:
    return await backend.list_calls(bot, status, limit, cursor)


async def _act(
    call_id: str,
    action: Action,
    req: CallActionRequest,
    backend: Backend,
    verifier: SignatureVerifier,
) -> CallActionResponse:
    message = auth.call_action_message(call_id, action, req)
    verifier.verify("CallAction", message, req.user, req.auth)
    return await backend.act_on_call(call_id, action, req)


@router.post("/calls/{call_id}/follow", response_model=CallActionResponse, tags=["calls"])
async def follow(
    call_id: str, req: CallActionRequest, backend: BackendDep, verifier: VerifierDep
) -> CallActionResponse:
    return await _act(call_id, "follow", req, backend, verifier)


@router.post("/calls/{call_id}/fade", response_model=CallActionResponse, tags=["calls"])
async def fade(
    call_id: str, req: CallActionRequest, backend: BackendDep, verifier: VerifierDep
) -> CallActionResponse:
    return await _act(call_id, "fade", req, backend, verifier)


# ---------------------------------------------------------------- den


@router.get("/den", response_model=DenResponse, tags=["den"])
async def list_den(
    backend: BackendDep,
    bot: LabelQuery = None,
    call_id: Annotated[str | None, Query(max_length=64)] = None,
    limit: Annotated[int, Query(ge=1, le=100)] = 50,
    cursor: CursorQuery = None,
) -> DenResponse:
    return await backend.list_den(bot, call_id, limit, cursor)


@router.post("/den", response_model=DenPostResponse, tags=["den"])
async def post_den(
    req: DenPostRequest, backend: BackendDep, verifier: VerifierDep
) -> DenPostResponse:
    verifier.verify("DenPost", auth.den_post_message(req), req.user, req.auth)
    return await backend.post_den(req)


# ---------------------------------------------------------------- venues


@router.post("/venues/derive", response_model=VenueLink, tags=["venues"])
async def link_derive(
    req: LinkDeriveRequest, backend: BackendDep, verifier: VerifierDep
) -> VenueLink:
    verifier.verify("LinkDerive", auth.link_derive_message(req), req.user, req.auth)
    return await backend.link_derive(req)


@router.post("/venues/binance", response_model=VenueLink, tags=["venues"])
async def link_binance(
    req: LinkBinanceRequest, backend: BackendDep, verifier: VerifierDep
) -> VenueLink:
    verifier.verify("LinkBinance", auth.link_binance_message(req), req.user, req.auth)
    return await backend.link_binance(req)


@router.post("/venues/binance/account", tags=["venues"])
async def binance_account(
    req: BinanceAccountRequest, request: Request, verifier: VerifierDep
) -> BinanceAccountResponse:
    runtime = request.app.state.runtime
    if runtime is None:
        raise ApiError(503, "not_ready", "Connect to the testnet backend to manage a Demo account.")
    verifier.verify(
        "BinanceAccount",
        {
            "bot": req.bot,
            "operation": req.operation,
            "apiKey": req.api_key,
            "issuedAt": req.auth.issued_at,
        },
        req.user,
        req.auth,
    )
    return await runtime.trader.manage_binance_account(req)
