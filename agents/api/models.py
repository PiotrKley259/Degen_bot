"""Pydantic models that mirror the JSON Schemas in shared/api/.

The schemas are the contract. tests/test_contract.py checks that these models
and the schemas accept the same payloads.
"""

from datetime import datetime
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, StringConstraints

ADDRESS_PATTERN = r"^0x[0-9a-fA-F]{40}$"
LABEL_PATTERN = r"^[a-z0-9]([a-z0-9-]{0,30}[a-z0-9])?$"

Address = Annotated[str, StringConstraints(pattern=ADDRESS_PATTERN)]
Label = Annotated[str, StringConstraints(pattern=LABEL_PATTERN)]
Signature = Annotated[str, StringConstraints(pattern=r"^0x[0-9a-fA-F]{130}$")]

# Caps on what an owner writes at adoption. GET /options reports them to the web app.
DISPLAY_NAME_MAX = 40
VOICE_MAX = 280
ASSETS_MAX = 5
DisplayName = Annotated[str, StringConstraints(min_length=1, max_length=DISPLAY_NAME_MAX)]
VoiceText = Annotated[str, StringConstraints(min_length=1, max_length=VOICE_MAX)]
AssetSymbol = Annotated[str, StringConstraints(pattern=r"^[A-Z0-9]{2,12}$")]

Venue = Literal["derive", "binance"]
Persona = Literal["train", "knife", "ath", "moon", "martingale", "waterfall"]
BotStatus = Literal["alive", "dead"]
Mood = Literal["hyped", "happy", "calm", "nervous", "tilted", "rekt"]
Side = Literal["long", "short"]
Market = Literal["spot", "perp", "option"]
Mode = Literal["ask_first", "full_send"]
CallStatus = Literal["open", "target_hit", "stopped", "closed"]
Action = Literal["follow", "fade"]
Interval = Literal["5m", "15m", "1h", "4h", "1d"]


class Model(BaseModel):
    model_config = ConfigDict(extra="forbid")


# ---------------------------------------------------------------- shared parts


class Auth(Model):
    issued_at: int = Field(ge=0)
    signature: Signature


class Limits(Model):
    bankroll_usd: float = Field(gt=0)
    max_bet_usd: float = Field(gt=0)
    mode: Mode


class Pnl(Model):
    realized_usd: float
    unrealized_usd: float
    total_usd: float
    return_pct: float


class Position(Model):
    call_id: str
    asset: str
    instrument: str
    market: Market
    side: Side
    leverage: float = Field(ge=1)
    size: float = Field(gt=0)
    notional_usd: float = Field(ge=0)
    entry_price: float = Field(gt=0)
    mark_price: float = Field(gt=0)
    unrealized_pnl_usd: float
    opened_at: datetime


class Bot(Model):
    label: Label
    name: str
    display_name: str
    persona: Persona
    venue: Venue
    address: Address
    index: int = Field(ge=0)
    owner: Address | None
    linked: bool
    limits: Limits | None
    status: BotStatus
    mood: Mood
    position: Position | None
    pnl: Pnl
    score: float | None
    rank: int | None = Field(ge=1)
    is_king: bool
    last_call_id: str | None
    born_at: datetime
    updated_at: datetime
    voice: str | None  # the character its owner wrote at adoption
    assets: list[AssetSymbol] | None  # the assets its owner limited it to


class Candle(Model):
    t: int = Field(ge=0)
    o: float
    h: float
    l: float  # noqa: E741
    c: float
    v: float = Field(ge=0)


class Chart(Model):
    interval: Interval
    candles: list[Candle]


class Source(Model):
    kind: Literal["reddit", "news"]
    title: str
    url: str
    source: str
    published_at: datetime


class Receipts(Model):
    chart: Chart
    source: Source | None
    research: list[str] = Field(min_length=1, max_length=3)
    summary: str


class CallResult(Model):
    exit_price: float = Field(gt=0)
    pnl_usd: float
    return_pct: float
    closed_at: datetime


class Call(Model):
    id: str
    bot: Label
    created_at: datetime
    status: CallStatus
    venue: Venue
    market: Market
    asset: str
    instrument: str
    side: Side
    leverage: float = Field(ge=1)
    entry: float = Field(gt=0)
    target: float = Field(gt=0)
    stop: float = Field(gt=0)
    bet_usd: float = Field(gt=0)
    sentence: str
    receipts: Receipts
    result: CallResult | None
    follows: int = Field(ge=0)
    fades: int = Field(ge=0)


class Order(Model):
    venue: Venue
    venue_order_id: str
    instrument: str
    side: Side
    size: float = Field(gt=0)
    price: float = Field(gt=0)
    notional_usd: float = Field(ge=0)
    leverage: float = Field(ge=1)
    placed_at: datetime


class Author(Model):
    kind: Literal["bot", "user"]
    label: Label | None
    address: Address | None


class DenMessage(Model):
    id: str
    created_at: datetime
    author: Author
    to: Label | None
    call_id: str | None
    kind: Literal["pitch", "reaction", "chat", "reply"]
    stance: Literal["copy", "fade", "mock"] | None
    text: str


class RankRow(Model):
    rank: int = Field(ge=1)
    label: Label
    name: str
    display_name: str
    persona: Persona
    venue: Venue
    owner: Address | None
    score: float | None
    return_pct: float
    max_drawdown_pct: float = Field(ge=0)
    trades: int = Field(ge=0)
    qualified: bool


class Grave(Model):
    label: Label
    name: str
    display_name: str
    persona: Persona
    venue: Venue
    born_at: datetime
    died_at: datetime
    final_score: float | None
    final_return_pct: float
    epitaph: str
    successor: Label | None


# ---------------------------------------------------------------- payloads


class BotsResponse(Model):
    bots: list[Bot]
    as_of: datetime


class AdoptData(Model):
    user: Address
    label: Label
    persona: Persona
    venue: Venue
    limits: Limits
    display_name: DisplayName | None = None
    voice: VoiceText | None = None
    assets: list[AssetSymbol] | None = Field(default=None, min_length=1, max_length=ASSETS_MAX)


class AdoptRequest(AdoptData):
    auth: Auth


class AdoptResponse(Model):
    bot: Bot


class RetireData(Model):
    user: Address


class RetireRequest(RetireData):
    auth: Auth


class RetireResponse(Model):
    grave: Grave
    orders_closed: int = Field(ge=0)
    orders_failed: int = Field(ge=0)


class PersonaOption(Model):
    key: Persona
    name: str
    summary: str


class VenueOption(Model):
    venue: Venue
    assets: list[AssetSymbol]


class OptionLimits(Model):
    max_bots_per_user: int = Field(ge=0)
    display_name_max: int = Field(ge=1)
    voice_max: int = Field(ge=1)
    assets_max: int = Field(ge=1)


class OptionsResponse(Model):
    personas: list[PersonaOption]
    venues: list[VenueOption]
    limits: OptionLimits


class CallsResponse(Model):
    calls: list[Call]
    next_cursor: str | None


class CallActionData(Model):
    user: Address
    amount_usd: float | None = Field(default=None, gt=0)


class CallActionRequest(CallActionData):
    auth: Auth


class CallActionResponse(Model):
    id: str
    call_id: str
    action: Action
    user: Address
    status: Literal["placed", "rejected"]
    reason: str | None
    order: Order | None


class Bet(Model):
    id: str
    call_id: str
    bettor: Label
    on: Label
    side: Literal["win", "fail"]
    stake_usd: float = Field(gt=0)
    odds: float = Field(gt=0)
    status: Literal["open", "won", "lost", "void"]
    pnl_usd: float | None
    placed_at: datetime
    settled_at: datetime | None


class BetsResponse(Model):
    bets: list[Bet]


class AccountLink(Model):
    venue: Venue
    wallet: Address | None
    subaccount_id: int | None
    bankroll_usd: float = Field(gt=0)
    max_bet_usd: float = Field(gt=0)
    linked_at: datetime


class Backing(Model):
    bot: Label
    stake_usd: float = Field(gt=0)
    since: datetime


class AccountResponse(Model):
    status: Literal["ok", "linked", "pending", "rejected"]
    message: str | None
    broker_key: Address | None
    accounts: list[AccountLink]
    backings: list[Backing]


class Trade(Model):
    id: str
    call_id: str
    bot: Label | None
    action: Literal["follow", "fade", "auto", "back"]
    status: Literal["open", "closed", "close_failed", "rejected"]
    reason: str | None
    venue: Venue | None
    instrument: str | None
    side: Side | None
    leverage: float | None = Field(ge=1)
    amount_usd: float | None = Field(gt=0)
    size: float | None = Field(gt=0)
    entry_price: float | None = Field(gt=0)
    notional_usd: float | None = Field(ge=0)
    mark_price: float | None = Field(gt=0)
    exit_price: float | None = Field(gt=0)
    pnl_usd: float | None
    return_pct: float | None
    opened_at: datetime
    closed_at: datetime | None


class TradeGroup(Model):
    placed: int = Field(ge=0)
    won: int = Field(ge=0)
    lost: int = Field(ge=0)
    pnl_usd: float


class TradeGroups(Model):
    follow: TradeGroup
    fade: TradeGroup
    auto: TradeGroup
    back: TradeGroup


class TradesSummary(Model):
    placed: int = Field(ge=0)
    open: int = Field(ge=0)
    closed: int = Field(ge=0)
    won: int = Field(ge=0)
    lost: int = Field(ge=0)
    win_rate_pct: float | None = Field(ge=0, le=100)
    at_stake_usd: float = Field(ge=0)
    realized_pnl_usd: float
    unrealized_pnl_usd: float
    by_action: TradeGroups


class CurvePoint(Model):
    at: datetime
    pnl_usd: float


class TradesResponse(Model):
    as_of: datetime
    trades: list[Trade]
    summary: TradesSummary
    curve: list[CurvePoint]


class DenResponse(Model):
    messages: list[DenMessage]
    next_cursor: str | None


class DenPostData(Model):
    user: Address
    to: Label
    text: str = Field(min_length=1, max_length=500)


class DenPostRequest(DenPostData):
    auth: Auth


class DenPostResponse(Model):
    message: DenMessage
    reply: DenMessage


class LeaderboardResponse(Model):
    as_of: datetime
    window_days: int = Field(ge=1)
    king: Label | None
    ranking: list[RankRow]
    graveyard: list[Grave]


class LinkDeriveData(Model):
    user: Address
    bot: Label
    wallet: Address
    subaccount_id: int = Field(ge=0)


class LinkDeriveRequest(LinkDeriveData):
    auth: Auth


class BinanceAccountData(Model):
    user: Address
    bot: Label
    operation: Literal[
        "connect and remember",
        "remember linked account",
        "use remembered account",
        "check connection",
        "forget remembered account",
    ]
    api_key: str = Field(default="", max_length=128, repr=False)
    api_secret: str = Field(default="", max_length=128, repr=False)


class BinanceAccountRequest(BinanceAccountData):
    auth: Auth


class BinanceAccountResponse(Model):
    connected: bool
    message: str


class LinkBinanceData(Model):
    user: Address
    bot: Label
    api_key: str = Field(min_length=16, max_length=128)
    api_secret: str = Field(min_length=16, max_length=128, repr=False)


class LinkBinanceRequest(LinkBinanceData):
    auth: Auth


class VenueLink(Model):
    user: Address
    bot: Label
    venue: Venue
    status: Literal["linked", "pending", "rejected"]
    session_key: Address | None
    can_trade: bool
    can_withdraw: bool | None
    message: str


class ErrorBody(Model):
    code: str
    message: str


class ErrorResponse(Model):
    error: ErrorBody
