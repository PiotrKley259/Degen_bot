"""Operator endpoints: what the LLM has cost, and retiring a bot by hand.

Not part of the shared contract: the web app does not use them. Access needs
ADMIN_TOKEN as a bearer token; without a token set, only calls from the same
machine are answered.
"""

import hmac
import time
from datetime import UTC, datetime

from fastapi import APIRouter, Request
from pydantic import BaseModel

from agents.api.errors import ApiError
from agents.llm import start_of_day

router = APIRouter(prefix="/admin", tags=["admin"])
LOOPBACK = {"127.0.0.1", "::1", "localhost"}


class Usage(BaseModel):
    bot: str | None  # null: calls not made for a bot
    requests: int
    failed: int
    input_tokens: int
    output_tokens: int
    cost_usd: float


class Period(BaseModel):
    since: datetime
    requests: int
    failed: int
    input_tokens: int
    output_tokens: int
    cost_usd: float
    per_bot: list[Usage]


class Budget(BaseModel):
    daily_usd: float
    spent_today_usd: float
    over_budget: bool
    warning: str | None


class CostsResponse(BaseModel):
    as_of: datetime
    model: str
    llm_enabled: bool
    budget: Budget
    today: Period
    month: Period


class RetireRequest(BaseModel):
    by: str = "the house"  # who retired it, for the epitaph


class RetireResponse(BaseModel):
    label: str
    name: str  # the ENS name after the move under the graveyard
    epitaph: str
    orders_closed: int
    orders_failed: int


def start_of_month(now: float) -> int:
    moment = datetime.fromtimestamp(now, UTC)
    return int(moment.replace(day=1, hour=0, minute=0, second=0, microsecond=0).timestamp())


def _allowed(request: Request) -> None:
    token = request.app.state.settings.admin_token.get_secret_value()
    if token:
        sent = request.headers.get("authorization", "")
        if not hmac.compare_digest(sent.encode(), f"Bearer {token}".encode()):
            raise ApiError(401, "unauthorized", "Send the admin token as a bearer token.")
    elif request.client is None or request.client.host not in LOOPBACK:
        raise ApiError(403, "forbidden", "Set ADMIN_TOKEN to use this from another machine.")


def _period(rows: list[dict], since: int) -> Period:
    per_bot = [
        Usage(
            bot=row["bot"] or None,
            requests=row["requests"],
            failed=row["failed"] or 0,
            input_tokens=row["input"] or 0,
            output_tokens=row["output"] or 0,
            cost_usd=round(row["cost"] or 0.0, 6),
        )
        for row in rows
    ]
    return Period(
        since=datetime.fromtimestamp(since, UTC),
        requests=sum(u.requests for u in per_bot),
        failed=sum(u.failed for u in per_bot),
        input_tokens=sum(u.input_tokens for u in per_bot),
        output_tokens=sum(u.output_tokens for u in per_bot),
        cost_usd=round(sum(u.cost_usd for u in per_bot), 6),
        per_bot=per_bot,
    )


@router.get("/costs", response_model=CostsResponse)
async def costs(request: Request) -> CostsResponse:
    """LLM requests, tokens and estimated cost, today and this month (UTC), per bot."""
    _allowed(request)
    settings = request.app.state.settings
    runtime = request.app.state.runtime
    now = time.time()
    day, month = start_of_day(now), start_of_month(now)
    if runtime is None:  # MOCK=1 never calls the LLM
        today, this_month, enabled = _period([], day), _period([], month), False
    else:
        today = _period(runtime.repo.llm_totals(day), day)
        this_month = _period(runtime.repo.llm_totals(month), month)
        enabled = runtime.llm.enabled
    limit = settings.daily_llm_budget_usd
    over = today.cost_usd >= limit
    warning = None
    if over:
        warning = (
            f"Today's LLM cost of {today.cost_usd:.4f} USD has passed DAILY_LLM_BUDGET_USD "
            f"({limit:.2f}). Bots use scripted lines until midnight UTC."
        )
    elif today.cost_usd >= 0.8 * limit:
        warning = f"Today's LLM cost is above 80% of DAILY_LLM_BUDGET_USD ({limit:.2f})."
    return CostsResponse(
        as_of=datetime.fromtimestamp(now, UTC),
        model=settings.hf_model,
        llm_enabled=enabled,
        budget=Budget(
            daily_usd=limit, spent_today_usd=today.cost_usd, over_budget=over, warning=warning
        ),
        today=today,
        month=this_month,
    )


@router.post("/bots/{label}/retire", response_model=RetireResponse)
async def retire(label: str, request: Request, body: RetireRequest | None = None) -> RetireResponse:
    """Send any live bot to the graveyard, house bot or adopted. No child is bred for it
    here: the evolution loop fills an empty house seat on its next round."""
    _allowed(request)
    runtime = request.app.state.runtime
    if runtime is None:
        raise ApiError(503, "not_ready", "MOCK=1 has no real fleet to retire from.")
    by = " ".join((body.by if body else "the house").split())[:40] or "the house"
    done = await runtime.retire_bot(label, by)
    project = request.app.state.settings.ens_project_name
    return RetireResponse(
        label=label,
        name=done.bot.state.get("ens_name") or f"{label}.graveyard.{project}",
        epitaph=done.bot.epitaph or "",
        orders_closed=done.orders_closed,
        orders_failed=done.orders_failed,
    )
