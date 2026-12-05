"""The real backend: everything it returns comes from the database the bot loop writes."""

from datetime import UTC, datetime

from agents import accounting, portfolio, scoring
from agents.api import models
from agents.api.errors import ApiError, not_found
from agents.api.models import (
    Action,
    AdoptData,
    AdoptResponse,
    Author,
    Bet,
    BetsResponse,
    Bot,
    BotsResponse,
    Call,
    CallActionData,
    CallActionResponse,
    CallResult,
    CallsResponse,
    CallStatus,
    DenMessage,
    DenPostData,
    DenPostResponse,
    DenResponse,
    Grave,
    LeaderboardResponse,
    LinkBinanceData,
    LinkDeriveData,
    OptionLimits,
    OptionsResponse,
    Order,
    PersonaOption,
    Pnl,
    Position,
    RankRow,
    Receipts,
    RetireData,
    RetireResponse,
    TradesResponse,
    VenueLink,
    VenueOption,
)
from agents.backend.base import Backend
from agents.bots import PERSONAS, persona_for
from agents.repo import BotRow, CallRow, DenRow
from agents.runtime import Runtime


def _now() -> datetime:
    return datetime.now(UTC).replace(microsecond=0)


def _time(seconds: int) -> datetime:
    return datetime.fromtimestamp(seconds, UTC)


def _page(read, *args):
    try:
        return read(*args)
    except ValueError as exc:
        raise ApiError(422, "invalid_request", str(exc)) from exc


class LiveBackend(Backend):
    def __init__(self, runtime: Runtime) -> None:
        self.runtime = runtime
        self.settings = runtime.settings
        self.repo = runtime.repo
        self.engine = runtime.engine

    # ------------------------------------------------------------ views

    def _mood(self, bot: BotRow, equity: float, open_calls: list[CallRow]) -> str:
        if bot.status == "dead" or equity <= 0.5 * self.engine.bankroll(bot):
            return "rekt"
        closed = self.repo.closed_calls(bot.label)[-2:]
        if len(closed) == 2 and all((call.pnl_usd or 0) < 0 for call in closed):
            return "tilted"
        if open_calls:
            unrealized = self.engine.unrealized(bot.label)
            if unrealized != 0:
                return "hyped" if unrealized > 0 else "nervous"
        if closed and (closed[-1].pnl_usd or 0) > 0:
            return "happy"
        return persona_for(bot.persona).idle_mood

    def _position(self, call: CallRow) -> Position:
        mark = self.engine.price(call) or call.entry
        size = accounting.size(call)
        return Position(
            call_id=call.id,
            asset=call.asset,
            instrument=call.instrument,
            market=call.market,
            side=call.side,
            leverage=call.leverage,
            size=size,
            notional_usd=round(size * mark, 2),
            entry_price=call.entry,
            mark_price=mark,
            unrealized_pnl_usd=round(accounting.pnl_usd(call, mark), 2),
            opened_at=_time(call.created_at),
        )

    def _bot(self, bot: BotRow) -> Bot:
        bankroll = self.engine.bankroll(bot)
        realized = self.repo.realized(bot.label) + self.repo.bets_realized(bot.label)
        unrealized = self.engine.unrealized(bot.label) if bot.status == "alive" else 0.0
        total = realized + unrealized
        open_calls = self.repo.open_calls(bot.label)
        last = self.repo.last_announced_call(bot.label)
        standing = self.runtime.standing(bot.label)
        return Bot(
            label=bot.label,
            name=f"{bot.label}.{self.settings.ens_project_name}",
            display_name=bot.display_name,
            persona=bot.persona,
            venue=bot.venue,
            address=bot.address,
            index=bot.index,
            owner=bot.owner,
            linked=bot.linked,
            limits=bot.limits,
            status=bot.status,
            mood=self._mood(bot, bankroll + total, open_calls),
            position=self._position(open_calls[-1]) if open_calls else None,
            pnl=Pnl(
                realized_usd=round(realized, 2),
                unrealized_usd=round(unrealized, 2),
                total_usd=round(total, 2),
                return_pct=round(total / bankroll * 100, 2),
            ),
            score=standing.score,
            rank=standing.rank,
            is_king=standing.is_king,
            last_call_id=last.id if last else None,
            born_at=_time(bot.born_at),
            updated_at=_time(bot.updated_at),
            voice=bot.params.get("voice"),
            assets=bot.params.get("assets"),
        )

    def _grave(self, bot: BotRow) -> Grave:
        project = self.settings.ens_project_name
        return Grave(
            label=bot.label,
            name=bot.state.get("ens_name") or f"{bot.label}.graveyard.{project}",
            display_name=bot.display_name,
            persona=bot.persona,
            venue=bot.venue,
            born_at=_time(bot.born_at),
            died_at=_time(bot.died_at or bot.updated_at),
            final_score=bot.final_score,
            final_return_pct=bot.final_return_pct or 0.0,
            epitaph=bot.epitaph or "",
            successor=bot.successor,
        )

    def _assets(self, venue: str) -> list[str]:
        """Watched assets the venue lists right now: what a bot there can trade."""
        market = self.runtime.market
        listed = set(market.assets(venue, "perp")) | set(market.assets(venue, "spot"))
        return [
            asset
            for asset in self.settings.watch_asset_list
            if asset in listed and market.reference(asset) is not None
        ]

    @staticmethod
    def _call(call: CallRow) -> Call:
        result = None
        if call.status != "open" and call.exit_price is not None:
            result = CallResult(
                exit_price=call.exit_price,
                pnl_usd=round(call.pnl_usd or 0.0, 2),
                return_pct=call.return_pct or 0.0,
                closed_at=_time(call.closed_at or call.created_at),
            )
        return Call(
            id=call.id,
            bot=call.bot,
            created_at=_time(call.created_at),
            status=call.status,
            venue=call.venue,
            market=call.market,
            asset=call.asset,
            instrument=call.instrument,
            side=call.side,
            leverage=call.leverage,
            entry=call.entry,
            target=call.target,
            stop=call.stop,
            bet_usd=call.bet_usd,
            sentence=call.sentence,
            receipts=Receipts.model_validate(call.receipts),
            result=result,
            follows=call.follows,
            fades=call.fades,
        )

    @staticmethod
    def _message(row: DenRow) -> DenMessage:
        return DenMessage(
            id=row.id,
            created_at=_time(row.created_at),
            author=Author(kind=row.author_kind, label=row.author_label, address=row.author_address),
            to=row.to_label,
            call_id=row.call_id,
            kind=row.kind,
            stance=row.stance,
            text=row.text,
        )

    # ------------------------------------------------------------ reads

    async def list_bots(self, owner: str | None) -> BotsResponse:
        bots = self.repo.bots(status="alive", owner=owner)
        return BotsResponse(bots=[self._bot(bot) for bot in bots], as_of=_now())

    async def get_bot(self, label: str) -> Bot | None:
        bot = self.repo.bot(label)
        return self._bot(bot) if bot and bot.status == "alive" else None

    async def list_calls(
        self, bot: str | None, status: CallStatus | None, limit: int, cursor: str | None
    ) -> CallsResponse:
        calls, next_cursor = _page(self.repo.calls_page, bot, status, limit, cursor)
        return CallsResponse(calls=[self._call(call) for call in calls], next_cursor=next_cursor)

    async def list_den(
        self, bot: str | None, call_id: str | None, limit: int, cursor: str | None
    ) -> DenResponse:
        rows, next_cursor = _page(self.repo.den_page, bot, call_id, limit, cursor)
        return DenResponse(messages=[self._message(row) for row in rows], next_cursor=next_cursor)

    async def leaderboard(self) -> LeaderboardResponse:
        evolution = self.runtime.evolution
        project = self.settings.ens_project_name
        ranking = [
            RankRow(
                rank=row.rank,
                label=row.bot.label,
                name=f"{row.bot.label}.{project}",
                display_name=row.bot.display_name,
                persona=row.bot.persona,
                venue=row.bot.venue,
                owner=row.bot.owner,
                score=row.stats.score,
                return_pct=row.stats.return_pct,
                max_drawdown_pct=row.stats.max_drawdown_pct,
                trades=row.stats.trades,
                qualified=row.stats.qualified,
            )
            for row in evolution.table()
        ]
        graveyard = [self._grave(bot) for bot in self.repo.graves()]
        return LeaderboardResponse(
            as_of=_now(),
            window_days=scoring.WINDOW_DAYS,
            king=evolution.king(),
            ranking=ranking,
            graveyard=graveyard,
        )

    # ------------------------------------------------------------ writes

    async def list_bets(self, bot: str | None, call_id: str | None, limit: int) -> BetsResponse:
        return BetsResponse(
            bets=[
                Bet(
                    id=f"bet_{row['seq']:06d}",
                    call_id=row["call_id"],
                    bettor=row["bettor"],
                    on=row["on_bot"],
                    side=row["side"],
                    stake_usd=row["stake_usd"],
                    odds=row["odds"],
                    status=row["status"],
                    pnl_usd=row["pnl_usd"],
                    placed_at=_time(row["created_at"]),
                    settled_at=_time(row["settled_at"]) if row["settled_at"] else None,
                )
                for row in self.repo.bets(bot, call_id, limit)
            ]
        )

    async def trades(self, user: str) -> TradesResponse:
        calls: dict[str, CallRow | None] = {}

        def mark(row) -> float | None:
            if row["call_id"] not in calls:
                calls[row["call_id"]] = self.repo.call(row["call_id"])
            call = calls[row["call_id"]]
            return self.engine.price(call) if call else None

        return portfolio.build(self.repo.actions_of_user(user), mark, _now())

    async def adopt(self, req: AdoptData) -> AdoptResponse:
        if req.assets is not None:
            offered = self._assets(req.venue)
            unknown = [asset for asset in req.assets if asset not in offered]
            if unknown or len(set(req.assets)) != len(req.assets):
                raise ApiError(
                    422, "invalid_request",
                    f"Choose each asset once from what {req.venue} lists: "
                    f"{', '.join(offered) or 'nothing yet, try again in a minute'}.",
                )  # fmt: skip
        bot = await self.runtime.fleet.adopt(
            req.user, req.label, req.persona, req.venue, req.limits.model_dump(),
            req.display_name, req.voice, req.assets,
        )  # fmt: skip
        return AdoptResponse(bot=self._bot(bot))

    async def retire(self, label: str, req: RetireData) -> RetireResponse:
        bot = self.repo.bot(label)
        if bot is None or bot.status != "alive":
            raise not_found(f"No live bot named {label}.")
        if not bot.owner or bot.owner.lower() != req.user.lower():
            raise ApiError(403, "not_owner", f"Only the owner of {label} can retire it.")
        done = await self.runtime.retire_bot(label, "its owner")
        return RetireResponse(
            grave=self._grave(done.bot),
            orders_closed=done.orders_closed,
            orders_failed=done.orders_failed,
        )

    async def options(self) -> OptionsResponse:
        retired = self.settings.retired_persona_list
        return OptionsResponse(
            personas=[
                PersonaOption(key=persona.key, name=persona.name, summary=persona.summary)
                for persona in PERSONAS.values()
                if persona.key not in retired
            ],
            venues=[
                VenueOption(venue=venue, assets=self._assets(venue))
                for venue in ("derive", "binance")
            ],
            limits=OptionLimits(
                max_bots_per_user=self.settings.max_bots_per_user,
                display_name_max=models.DISPLAY_NAME_MAX,
                voice_max=models.VOICE_MAX,
                assets_max=models.ASSETS_MAX,
            ),
        )

    async def act_on_call(
        self, call_id: str, action: Action, req: CallActionData
    ) -> CallActionResponse:
        outcome = await self.runtime.trader.act(call_id, action, req.user, req.amount_usd)
        order = outcome.order
        return CallActionResponse(
            id=outcome.id,
            call_id=outcome.call_id,
            action=action,
            user=req.user,
            status=outcome.status,
            reason=outcome.reason,
            order=order
            and Order(
                venue=order.venue,
                venue_order_id=order.venue_order_id,
                instrument=order.instrument,
                side=order.side,
                size=order.size,
                price=order.price,
                notional_usd=order.notional_usd,
                leverage=max(1.0, order.leverage),
                placed_at=_time(order.placed_at),
            ),
        )

    async def post_den(self, req: DenPostData) -> DenPostResponse:
        message, reply = await self.runtime.den.chat(req.user, req.to, req.text)
        return DenPostResponse(message=self._message(message), reply=self._message(reply))

    async def link_derive(self, req: LinkDeriveData) -> VenueLink:
        result = await self.runtime.trader.link_derive(
            req.bot, req.user, req.wallet, req.subaccount_id
        )
        return self._link(req.user, req.bot, "derive", result)

    async def link_binance(self, req: LinkBinanceData) -> VenueLink:
        result = await self.runtime.trader.link_binance(
            req.bot, req.user, req.api_key, req.api_secret
        )
        return self._link(req.user, req.bot, "binance", result)

    @staticmethod
    def _link(user: str, bot: str, venue: str, result) -> VenueLink:
        return VenueLink(
            user=user,
            bot=bot,
            venue=venue,
            status=result.status,
            session_key=result.session_key,
            can_trade=result.access.can_trade,
            can_withdraw=result.access.can_withdraw,
            message=result.access.detail,
        )

    async def a2a_reply(
        self, label: str, text: str, sender: str | None, metadata: dict | None = None
    ) -> str:
        return await self.runtime.den.receive(label, text, metadata)
