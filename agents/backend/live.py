"""The real backend. Until the bots exist (M2 to M6) it has nothing to show:
reads return empty lists and writes say they are not ready."""

from datetime import UTC, datetime

from agents.api.errors import not_found, not_ready
from agents.api.models import (
    Action,
    AdoptRequest,
    AdoptResponse,
    Bot,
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
    VenueLink,
)
from agents.backend.base import Backend


def _now() -> datetime:
    return datetime.now(UTC).replace(microsecond=0)


class LiveBackend(Backend):
    async def list_bots(self, owner: str | None) -> BotsResponse:
        return BotsResponse(bots=[], as_of=_now())

    async def get_bot(self, label: str) -> Bot | None:
        return None

    async def adopt(self, req: AdoptRequest) -> AdoptResponse:
        raise not_ready("Adopting a bot")

    async def list_calls(
        self, bot: str | None, status: CallStatus | None, limit: int, cursor: str | None
    ) -> CallsResponse:
        return CallsResponse(calls=[], next_cursor=None)

    async def act_on_call(
        self, call_id: str, action: Action, req: CallActionRequest
    ) -> CallActionResponse:
        raise not_found(f"No call with id {call_id}.")

    async def list_den(
        self, bot: str | None, call_id: str | None, limit: int, cursor: str | None
    ) -> DenResponse:
        return DenResponse(messages=[], next_cursor=None)

    async def post_den(self, req: DenPostRequest) -> DenPostResponse:
        raise not_found(f"No bot named {req.to}.")

    async def leaderboard(self) -> LeaderboardResponse:
        return LeaderboardResponse(as_of=_now(), window_days=7, king=None, ranking=[], graveyard=[])

    async def link_derive(self, req: LinkDeriveRequest) -> VenueLink:
        raise not_ready("Linking a Derive account")

    async def link_binance(self, req: LinkBinanceRequest) -> VenueLink:
        raise not_ready("Linking a Binance account")

    async def a2a_reply(self, label: str, text: str, sender: str | None) -> str:
        raise not_found(f"No bot named {label}.")
