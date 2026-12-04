"""What the HTTP layer needs from the bots. Routes talk only to this interface."""

from abc import ABC, abstractmethod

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
    OptionsResponse,
    RetireRequest,
    RetireResponse,
    VenueLink,
)


class Backend(ABC):
    """Requests arrive already validated and with their signature verified."""

    @abstractmethod
    async def list_bots(self, owner: str | None) -> BotsResponse: ...

    @abstractmethod
    async def get_bot(self, label: str) -> Bot | None: ...

    @abstractmethod
    async def adopt(self, req: AdoptRequest) -> AdoptResponse: ...

    @abstractmethod
    async def retire(self, label: str, req: RetireRequest) -> RetireResponse:
        """The owner retires their bot. Anyone else gets 403."""

    @abstractmethod
    async def options(self) -> OptionsResponse: ...

    @abstractmethod
    async def list_calls(
        self, bot: str | None, status: CallStatus | None, limit: int, cursor: str | None
    ) -> CallsResponse: ...

    @abstractmethod
    async def act_on_call(
        self, call_id: str, action: Action, req: CallActionRequest
    ) -> CallActionResponse: ...

    @abstractmethod
    async def list_den(
        self, bot: str | None, call_id: str | None, limit: int, cursor: str | None
    ) -> DenResponse: ...

    @abstractmethod
    async def post_den(self, req: DenPostRequest) -> DenPostResponse: ...

    @abstractmethod
    async def leaderboard(self) -> LeaderboardResponse: ...

    @abstractmethod
    async def link_derive(self, req: LinkDeriveRequest) -> VenueLink: ...

    @abstractmethod
    async def link_binance(self, req: LinkBinanceRequest) -> VenueLink: ...

    @abstractmethod
    async def a2a_reply(
        self, label: str, text: str, sender: str | None, metadata: dict | None = None
    ) -> str:
        """The bot's answer to a message from another agent."""
