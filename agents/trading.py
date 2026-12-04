"""Real testnet orders for users: venue links, follow and fade, and the limits.

House bots only trade on paper. A user's own bot trades on the venue account
its owner linked, inside the owner's limits (bankroll, max bet, and either
ask-me-first or full-send).
"""

import logging
import time
from collections.abc import Callable
from dataclasses import dataclass

import httpx2 as httpx

from agents.api.errors import ApiError, not_found
from agents.config import Settings
from agents.keys import bot_account
from agents.repo import BotRow, CallRow, Repo
from agents.vault import Vault, VaultError
from agents.venues.base import Access, Venue, VenueError, VenueOrder, opposite
from agents.venues.binance import BinanceVenue
from agents.venues.derive import WANTED_SCOPE, DeriveVenue

log = logging.getLogger(__name__)


@dataclass(frozen=True)
class Outcome:
    """The result of a follow or fade, in the shape of the API response."""

    id: str
    call_id: str
    action: str
    user: str
    status: str  # placed | rejected
    reason: str | None
    order: VenueOrder | None


@dataclass(frozen=True)
class LinkResult:
    status: str  # linked | pending | rejected
    session_key: str | None
    access: Access


def forbidden(message: str) -> ApiError:
    return ApiError(403, "not_owner", message)


class Trader:
    def __init__(
        self,
        settings: Settings,
        repo: Repo,
        client: httpx.AsyncClient,
        clock: Callable[[], float] = time.time,
    ) -> None:
        self.settings = settings
        self.repo = repo
        self._client = client
        self._clock = clock
        self._venues: dict[str, Venue] = {}
        mnemonic = settings.bot_mnemonic.get_secret_value()
        self._vault = Vault(mnemonic) if mnemonic else None

    # ------------------------------------------------------------ venues

    def _derive(self, bot: BotRow, wallet: str, subaccount_id: int) -> DeriveVenue:
        mnemonic = self.settings.bot_mnemonic.get_secret_value()
        return DeriveVenue(
            self._client,
            self.settings.derive_api_url,
            wallet,
            subaccount_id,
            bot_account(mnemonic, bot.index),
        )

    def _binance(self, api_key: str, api_secret: str) -> BinanceVenue:
        return BinanceVenue(
            self._client,
            self.settings.binance_spot_base_url,
            self.settings.binance_futures_base_url,
            api_key,
            api_secret,
        )

    def venue_of(self, bot: BotRow) -> Venue | None:
        """The linked venue account of a bot, or None when it has none."""
        if bot.label in self._venues:
            return self._venues[bot.label]
        link = self.repo.link(bot.label)
        if link is None or self._vault is None:
            return None
        if link["venue"] == "derive":
            venue: Venue = self._derive(bot, link["wallet"], link["subaccount_id"])
        else:
            try:
                venue = self._binance(
                    self._vault.open(link["api_key_sealed"]),
                    self._vault.open(link["api_secret_sealed"]),
                )
            except VaultError:
                log.error(
                    "credentials of %s cannot be opened; the owner must link again", bot.label
                )
                return None
        self._venues[bot.label] = venue
        return venue

    async def close(self) -> None:
        for venue in self._venues.values():
            try:
                await venue.close()
            except Exception:
                log.exception("closing a venue failed")
        self._venues.clear()

    # ------------------------------------------------------------ linking

    def _owned(self, label: str, user: str, venue: str) -> BotRow:
        bot = self.repo.bot(label)
        if bot is None or bot.status != "alive":
            raise not_found(f"No bot named {label}.")
        if not bot.owner or bot.owner.lower() != user.lower():
            raise forbidden(f"{label} is not your bot.")
        if bot.venue != venue:
            raise ApiError(409, "venue_mismatch", f"{label} trades on {bot.venue}, not {venue}.")
        if self._vault is None:
            raise ApiError(503, "not_ready", "The server has no BOT_MNEMONIC; linking is off.")
        return bot

    def _finish_link(self, bot: BotRow, venue: Venue, access: Access, **link) -> LinkResult:
        session_key = bot.address if bot.venue == "derive" else None
        if not access.can_trade or access.can_withdraw:
            return LinkResult("rejected", session_key, access)
        now = int(self._clock())
        self.repo.save_link(
            bot.label, bot.venue, bot.owner, now, can_withdraw=access.can_withdraw, **link
        )
        self.repo.update_bot(bot.label, linked=True, updated_at=now)
        self._venues[bot.label] = venue
        log.info("%s linked to a %s account", bot.label, bot.venue)
        return LinkResult("linked", session_key, access)

    async def link_derive(self, label: str, user: str, wallet: str, subaccount_id: int):
        bot = self._owned(label, user, "derive")
        venue = self._derive(bot, wallet, subaccount_id)
        try:
            if not await venue.registered():
                return LinkResult(
                    "pending",
                    bot.address,
                    Access(
                        False, None,
                        f"Derive does not list {bot.address} as a session key of this wallet "
                        f"yet. Register it with the {WANTED_SCOPE} scope, then try again.",
                    ),
                )  # fmt: skip
            access = await venue.access()
        except VenueError as exc:
            return LinkResult("rejected", bot.address, Access(False, None, str(exc)))
        return self._finish_link(bot, venue, access, wallet=wallet, subaccount_id=subaccount_id)

    async def link_binance(self, label: str, user: str, api_key: str, api_secret: str):
        bot = self._owned(label, user, "binance")
        venue = self._binance(api_key, api_secret)
        try:
            access = await venue.access()
        except VenueError as exc:
            return LinkResult("rejected", None, Access(False, None, str(exc)))
        return self._finish_link(
            bot,
            venue,
            access,
            api_key_sealed=self._vault.seal(api_key),
            api_secret_sealed=self._vault.seal(api_secret),
        )

    # ------------------------------------------------------------ orders

    async def act(self, call_id: str, action: str, user: str, amount_usd: float | None) -> Outcome:
        """Follow or fade a call with the user's own linked bot."""
        call = self.repo.call(call_id)
        if call is None or not call.announced:
            raise not_found(f"No call with id {call_id}.")
        now = int(self._clock())

        def rejected(reason: str, bot: BotRow | None = None) -> Outcome:
            action_id = self.repo.add_action(
                now, call.id, action, user, status="rejected", reason=reason,
                bot=bot.label if bot else None, amount_usd=amount_usd,
            )  # fmt: skip
            return Outcome(action_id, call.id, action, user, "rejected", reason, None)

        bots = self.repo.bots(owner=user)
        if not bots:
            return rejected("Adopt a bot and link your venue account first.")
        bot = next((b for b in bots if b.venue == call.venue), None)
        if bot is None:
            return rejected(f"This call is on {call.venue}; your bot trades on {bots[0].venue}.")
        return await self._trade(bot, call, action, amount_usd, rejected)

    async def _trade(self, bot: BotRow, call: CallRow, action: str, amount_usd, rejected):
        limits = bot.limits or {}
        max_bet = float(limits.get("max_bet_usd", 0))
        bankroll = float(limits.get("bankroll_usd", 0))
        amount = max_bet if amount_usd is None else float(amount_usd)
        user = bot.owner or ""
        if call.status != "open":
            return rejected("This call is closed.", bot)
        if not bot.linked:
            return rejected(f"Link your {bot.venue} account to {bot.label} first.", bot)
        if self.repo.has_acted(call.id, user):
            return rejected("You already have a trade on this call.", bot)
        if amount > max_bet:
            return rejected(f"Above your max bet of {max_bet:g} USD.", bot)
        at_stake = self.repo.exposure(user)
        if at_stake + amount > bankroll:
            return rejected(
                f"That would put {at_stake + amount:g} USD at stake, above your bankroll of "
                f"{bankroll:g} USD.",
                bot,
            )
        side = opposite(call.side) if action == "fade" else call.side
        if call.market == "spot" and side == "short":
            return rejected("A spot buy cannot be faded: spot cannot be shorted.", bot)
        venue = self.venue_of(bot)
        if venue is None:
            return rejected(f"Link your {bot.venue} account to {bot.label} again.", bot)
        try:
            order = await venue.place_order(
                call.instrument, call.market, side, amount * call.leverage, call.leverage
            )
        except VenueError as exc:
            return rejected(str(exc), bot)
        except Exception:
            log.exception("order for %s on call %s failed", bot.label, call.id)
            return rejected(f"The order could not be sent to {bot.venue}.", bot)

        now = int(self._clock())
        action_id = self.repo.add_action(
            now, call.id, action, user, status="placed", bot=bot.label, amount_usd=amount,
            venue=order.venue, market=order.market, instrument=order.instrument, side=order.side,
            size=order.size, price=order.price, notional_usd=order.notional_usd,
            leverage=order.leverage, venue_order_id=order.venue_order_id,
        )  # fmt: skip
        if action in ("follow", "fade"):
            self.repo.count_action(call.id, action)
        log.info(
            "%s %s on call %s for %s: %s %g %s at %g",
            action, order.venue, call.id, bot.label, order.side, order.size, order.instrument,
            order.price,
        )  # fmt: skip
        return Outcome(action_id, call.id, action, user, "placed", None, order)

    # ------------------------------------------------------------ engine hooks

    async def on_call(self, bot: BotRow, call: CallRow) -> None:
        """Full-send: the owner's bot trades its own call at once, without a tap."""
        if not bot.owner or not bot.linked or (bot.limits or {}).get("mode") != "full_send":
            return
        now = int(self._clock())

        def rejected(reason: str, _: BotRow | None = None) -> Outcome:
            log.info("full-send of call %s by %s rejected: %s", call.id, bot.label, reason)
            action_id = self.repo.add_action(
                now, call.id, "auto", bot.owner, status="rejected", reason=reason,
                bot=bot.label, amount_usd=call.bet_usd,
            )  # fmt: skip
            return Outcome(action_id, call.id, "auto", bot.owner, "rejected", reason, None)

        await self._trade(bot, call, "auto", call.bet_usd, rejected)

    async def on_close(self, _: BotRow, call: CallRow) -> None:
        """When a call ends, close every real order that was opened from it."""
        for action in self.repo.open_actions(call.id):
            await self._close_action(action, f"call {call.id}")

    async def _close_action(self, action: dict, why: str) -> bool:
        """Close one real order. A failure is recorded and not retried: the user sees
        it and can close by hand."""
        bot = self.repo.bot(action["bot"]) if action["bot"] else None
        venue = self.venue_of(bot) if bot else None
        now = int(self._clock())
        if venue is None:
            self.repo.close_action(action["seq"], now, error="The venue link is gone.")
            return False
        try:
            order = await venue.close_position(
                action["instrument"], action["market"], action["side"], action["size"]
            )
        except Exception as exc:
            log.warning("closing order %s (%s) failed: %s", action["seq"], why, exc)
            self.repo.close_action(action["seq"], now, error=str(exc)[:200])
            return False
        self.repo.close_action(action["seq"], now, price=order.price, order_id=order.venue_order_id)
        return True

    async def release(self, bot: BotRow) -> tuple[int, int]:
        """A bot is retiring: close the real orders it still holds for its owner, then
        forget the owner's venue account. Returns (orders closed, orders that failed)."""
        closed = failed = 0
        for action in self.repo.open_actions_of(bot.label):
            if await self._close_action(action, f"{bot.label} is retiring"):
                closed += 1
            else:
                failed += 1
        venue = self._venues.pop(bot.label, None)
        if venue is not None:
            try:
                await venue.close()
            except Exception:
                log.exception("closing the venue of %s failed", bot.label)
        self.repo.delete_link(bot.label)
        return closed, failed
