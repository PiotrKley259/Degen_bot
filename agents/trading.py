"""Real testnet orders for users: venue links, follow and fade, and the limits.

House bots only trade on paper. A user's own bot trades on the venue account
its owner linked, inside the owner's limits (bankroll, max bet, and either
ask-me-first or full-send).

A wallet can also link a venue account of its own, with its own bankroll and max
bet, and then follow or fade without adopting a bot. On Derive that account is
traded with one shared session key, the floor broker's (bot key number
BROKER_INDEX): the wallet registers it for trading only, as it would a bot's.
With such an account, or a linked bot, a wallet can back a bot: every new call of
that bot is mirrored onto the wallet's account at the stake it chose. The money
never leaves the wallet's own venue account.
"""

import logging
import time
from collections.abc import Callable
from dataclasses import dataclass

import httpx2 as httpx

from agents.api.errors import ApiError, not_found
from agents.api.models import BinanceAccountData, BinanceAccountResponse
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


BROKER_INDEX = 2**31 - 1  # the last address index of the bot mnemonic: never a bot's


@dataclass(frozen=True)
class Seat:
    """A wallet's own venue account, standing where a bot would in an order."""

    owner: str
    venue: str
    limits: dict
    label: None = None
    linked: bool = True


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

    def broker_address(self) -> str | None:
        """The session key a wallet registers on Derive to trade without a bot."""
        mnemonic = self.settings.bot_mnemonic.get_secret_value()
        return bot_account(mnemonic, BROKER_INDEX).address if mnemonic else None

    def _broker_derive(self, wallet: str, subaccount_id: int) -> DeriveVenue:
        mnemonic = self.settings.bot_mnemonic.get_secret_value()
        return DeriveVenue(
            self._client,
            self.settings.derive_api_url,
            wallet,
            subaccount_id,
            bot_account(mnemonic, BROKER_INDEX),
        )

    @staticmethod
    def _seat_key(user: str, venue: str) -> str:
        return f"@{user.lower()}:{venue}"  # no bot label starts with @

    def _seat_venue(self, user: str, venue_name: str) -> Venue | None:
        """The wallet's own account on a venue, or None when it has none."""
        key = self._seat_key(user, venue_name)
        if key in self._venues:
            return self._venues[key]
        row = self.repo.account(user, venue_name)
        if row is None or self._vault is None:
            return None
        if venue_name == "derive":
            venue: Venue = self._broker_derive(row["wallet"], row["subaccount_id"])
        else:
            try:
                venue = self._binance(
                    self._vault.open(row["api_key_sealed"]),
                    self._vault.open(row["api_secret_sealed"]),
                )
            except VaultError:
                log.error("account credentials of %s cannot be opened; link again", user)
                return None
        self._venues[key] = venue
        return venue

    def _seat(self, user: str, venue_name: str) -> "BotRow | Seat | None":
        """What trades for this wallet on a venue: its linked bot there, else its own
        account there, else its bot there that is not linked yet."""
        mine = [bot for bot in self.repo.bots(owner=user) if bot.venue == venue_name]
        linked = next((bot for bot in mine if bot.linked), None)
        if linked is not None:
            return linked
        row = self.repo.account(user, venue_name)
        if row is not None:
            limits = {"bankroll_usd": row["bankroll_usd"], "max_bet_usd": row["max_bet_usd"]}
            return Seat(user, venue_name, limits)
        return mine[0] if mine else None

    def venue_of(self, bot: "BotRow | Seat") -> Venue | None:
        """The linked venue account of a bot, or None when it has none."""
        if isinstance(bot, Seat):
            return self._seat_venue(bot.owner, bot.venue)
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

    def _finish_link(
        self, bot: BotRow, venue: Venue, access: Access, *, remember=False, **link
    ) -> LinkResult:
        session_key = bot.address if bot.venue == "derive" else None
        if not access.can_trade or access.can_withdraw:
            return LinkResult("rejected", session_key, access)
        now = int(self._clock())
        with self.repo.store.transaction():
            old = self.repo.link(bot.label)
            if bot.venue == "derive" and old and old["subaccount_id"] is not None:
                self.repo.store.execute(
                    "UPDATE actions SET subaccount_id=? WHERE bot=? AND venue='derive' "
                    "AND status='placed' AND closed_at IS NULL AND subaccount_id IS NULL",
                    (old["subaccount_id"], bot.label),
                )
            self.repo.save_link(
                bot.label, bot.venue, bot.owner, now, can_withdraw=access.can_withdraw, **link
            )
            self.repo.update_bot(bot.label, linked=True, updated_at=now)
            if remember:
                self._remember_binance(bot.owner, link)
        self._venues[bot.label] = venue
        log.info("%s linked to a %s account", bot.label, bot.venue)
        return LinkResult("linked", session_key, access)

    async def link_derive(self, label: str, user: str, wallet: str, subaccount_id: int):
        bot = self._owned(label, user, "derive")
        old = self.repo.link(label)
        if (
            old
            and old["wallet"]
            and old["wallet"].lower() != wallet.lower()
            and self.repo.open_actions_of(label)
        ):
            raise ApiError(409, "open_orders", "Close this bot's orders before changing wallets.")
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

    async def link_binance(
        self, label: str, user: str, api_key: str, api_secret: str, *, remember=False
    ):
        bot = self._owned(label, user, "binance")
        venue = self._binance(api_key, api_secret)
        try:
            access = await venue.access()
        except VenueError as exc:
            return LinkResult("rejected", None, Access(False, None, str(exc)))
        bot = self._owned(label, user, "binance")
        if self.repo.open_actions_of(label):
            old = self.repo.link(label)
            if old and self._vault.open(old["api_key_sealed"]) != api_key:
                raise ApiError(
                    409, "open_orders", "Close this bot's open orders before switching keys."
                )
        return self._finish_link(
            bot,
            venue,
            access,
            remember=remember,
            api_key_sealed=self._vault.seal(api_key),
            api_secret_sealed=self._vault.seal(api_secret),
        )

    def _remember_binance(self, user: str, link) -> None:
        self.repo.store.execute(
            "INSERT OR REPLACE INTO binance_accounts "
            "(owner,spot_url,futures_url,api_key_sealed,api_secret_sealed) VALUES(?,?,?,?,?)",
            (
                user,
                self.settings.binance_spot_base_url,
                self.settings.binance_futures_base_url,
                link["api_key_sealed"],
                link["api_secret_sealed"],
            ),
        )

    async def manage_binance_account(self, req: BinanceAccountData) -> BinanceAccountResponse:
        op = req.operation
        if op == "connect and remember":
            if min(len(req.api_key), len(req.api_secret)) < 16:
                raise ApiError(422, "invalid_request", "Enter a Demo API key and secret.")
            result = await self.link_binance(
                req.bot, req.user, req.api_key, req.api_secret, remember=True
            )
            ok = result.status == "linked"
            return BinanceAccountResponse(
                connected=ok,
                message=(
                    "Binance Demo connected. Account remembered for this wallet."
                    if ok
                    else result.access.detail
                ),
            )
        if req.api_key or req.api_secret:
            raise ApiError(422, "invalid_request", "Only a new connection accepts credentials.")
        db = self.repo.store
        if op == "forget remembered account":
            db.execute("DELETE FROM binance_accounts WHERE owner=?", (req.user,))
            return BinanceAccountResponse(
                connected=False,
                message=(
                    "Reusable account removed. Existing bot links keep their own credentials."
                ),
            )

        bot = self._owned(req.bot, req.user, "binance")
        reuse = op == "use remembered account"
        if reuse:
            source = db.one(
                "SELECT * FROM binance_accounts WHERE owner=? AND spot_url=? AND futures_url=?",
                (
                    req.user,
                    self.settings.binance_spot_base_url,
                    self.settings.binance_futures_base_url,
                ),
            )
            if source is None:
                raise ApiError(
                    404,
                    "no_saved_account",
                    "No Binance account remembered for this wallet and test environment.",
                )
            if bot.linked:
                raise ApiError(
                    409,
                    "already_linked",
                    "This bot already has a connection. Use Check connection.",
                )
        else:
            source = self.repo.link(bot.label)
            if (
                not source
                or source["user"].lower() != req.user.lower()
                or source["venue"] != "binance"
            ):
                raise ApiError(409, "not_linked", "Connect this bot to Binance Demo first.")

        key, secret = source["api_key_sealed"], source["api_secret_sealed"]
        try:
            venue = self._binance(self._vault.open(key), self._vault.open(secret))
            access = await venue.access()
        except (VaultError, VenueError) as exc:
            return BinanceAccountResponse(connected=False, message=str(exc))
        if not access.can_trade or access.can_withdraw:
            return BinanceAccountResponse(connected=False, message=access.detail)

        bot = self._owned(req.bot, req.user, "binance")
        if reuse:
            current = db.one(
                "SELECT api_key_sealed FROM binance_accounts WHERE owner=?", (req.user,)
            )
            if bot.linked or not current or current["api_key_sealed"] != key:
                raise ApiError(
                    409, "account_changed", "The account changed. Reopen connection settings."
                )
            self._finish_link(bot, venue, access, api_key_sealed=key, api_secret_sealed=secret)
        elif op == "remember linked account":
            current = self.repo.link(bot.label)
            if not current or current["api_key_sealed"] != key:
                raise ApiError(409, "account_changed", "The bot connection changed. Try again.")
            self._remember_binance(req.user, source)
        message = (
            "Account remembered for this wallet."
            if op == "remember linked account"
            else access.detail
        )
        return BinanceAccountResponse(connected=True, message=message)

    # ------------------------------------------------------------ a wallet's own account

    def _limits(self, bankroll_usd: float, max_bet_usd: float) -> None:
        if not (bankroll_usd > 0 and max_bet_usd > 0):
            raise ApiError(422, "invalid_request", "Bankroll and max bet must be above 0.")
        if max_bet_usd > bankroll_usd:
            raise ApiError(422, "invalid_request", "Max bet cannot exceed the bankroll.")
        if self._vault is None:
            raise ApiError(503, "not_ready", "The server has no BOT_MNEMONIC; linking is off.")

    async def _save_account(
        self, user: str, venue_name: str, venue: Venue, access: Access, bankroll_usd: float,
        max_bet_usd: float, **fields,
    ) -> tuple[str, str]:  # fmt: skip
        if not access.can_trade or access.can_withdraw:
            return "rejected", access.detail
        self.repo.save_account(
            user, venue_name, int(self._clock()), bankroll_usd, max_bet_usd, **fields
        )
        old = self._venues.pop(self._seat_key(user, venue_name), None)
        if old is not None and old is not venue:
            try:
                await old.close()
            except Exception:
                log.exception("closing a replaced venue failed")
        self._venues[self._seat_key(user, venue_name)] = venue
        log.info("%s linked a %s account of their own", user, venue_name)
        return "linked", access.detail

    async def link_account_derive(
        self, user: str, wallet: str, subaccount_id: int, bankroll_usd: float, max_bet_usd: float
    ) -> tuple[str, str]:
        """(status, message): linked, pending (the broker key is not registered yet) or rejected."""
        self._limits(bankroll_usd, max_bet_usd)
        old = self.repo.account(user, "derive")
        moved = old and old["wallet"] and old["wallet"].lower() != wallet.lower()
        if moved and self.repo.open_account_actions(user, "derive"):
            raise ApiError(409, "open_orders", "Close your open orders before changing wallets.")
        venue = self._broker_derive(wallet, subaccount_id)
        try:
            if not await venue.registered():
                return (
                    "pending",
                    f"Derive does not list {self.broker_address()} as a session key of this "
                    f"wallet yet. Register it with the {WANTED_SCOPE} scope, then try again.",
                )
            access = await venue.access()
        except VenueError as exc:
            return "rejected", str(exc)
        return await self._save_account(
            user, "derive", venue, access, bankroll_usd, max_bet_usd,
            wallet=wallet, subaccount_id=subaccount_id,
        )  # fmt: skip

    async def link_account_binance(
        self, user: str, api_key: str, api_secret: str, bankroll_usd: float, max_bet_usd: float
    ) -> tuple[str, str]:
        self._limits(bankroll_usd, max_bet_usd)
        if min(len(api_key), len(api_secret)) < 16:
            raise ApiError(422, "invalid_request", "Enter a Demo API key and secret.")
        old = self.repo.account(user, "binance")
        busy = old and self.repo.open_account_actions(user, "binance")
        if busy and self._vault.open(old["api_key_sealed"]) != api_key:
            raise ApiError(409, "open_orders", "Close your open orders before switching keys.")
        venue = self._binance(api_key, api_secret)
        try:
            access = await venue.access()
        except VenueError as exc:
            return "rejected", str(exc)
        sealed = {
            "api_key_sealed": self._vault.seal(api_key),
            "api_secret_sealed": self._vault.seal(api_secret),
        }
        return await self._save_account(
            user, "binance", venue, access, bankroll_usd, max_bet_usd, **sealed
        )

    async def forget_account(self, user: str, venue_name: str) -> None:
        """Forget the wallet's account on a venue. Refused while it still holds orders."""
        if self.repo.open_account_actions(user, venue_name):
            raise ApiError(
                409,
                "open_orders",
                "This account still holds open orders. They close with their calls.",
            )
        self.repo.delete_account(user, venue_name)
        venue = self._venues.pop(self._seat_key(user, venue_name), None)
        if venue is not None:
            try:
                await venue.close()
            except Exception:
                log.exception("closing a forgotten venue failed")

    # ------------------------------------------------------------ backing a bot

    def back(self, user: str, label: str, stake_usd: float) -> None:
        """From now on, mirror every new call of `label` onto the wallet's account."""
        bot = self.repo.bot(label)
        if bot is None or bot.status != "alive":
            raise not_found(f"No bot named {label}.")
        if bot.owner and bot.owner.lower() == user.lower():
            raise ApiError(
                409, "own_bot", f"{label} is your own bot: set it to trade on its own instead."
            )
        seat = self._seat(user, bot.venue)
        if seat is None or not seat.linked:
            raise ApiError(
                409,
                "not_linked",
                f"{label} trades on {bot.venue}: link a {bot.venue} account first.",
            )
        max_bet = float((seat.limits or {}).get("max_bet_usd", 0))
        if not stake_usd > 0:
            raise ApiError(422, "invalid_request", "The stake must be above 0.")
        if stake_usd > max_bet:
            raise ApiError(422, "invalid_request", f"Above your max bet of {max_bet:g} USD.")
        self.repo.save_backing(user, label, stake_usd, int(self._clock()))
        log.info("%s backs %s with %g USD a call", user, label, stake_usd)

    def unback(self, user: str, label: str) -> None:
        """Stop mirroring. Orders already open stay until their calls end."""
        self.repo.delete_backing(user, label)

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

        seat = self._seat(user, call.venue)
        if seat is None:
            bots = self.repo.bots(owner=user)
            if bots:
                return rejected(
                    f"This call is on {call.venue}; your bot trades on {bots[0].venue}."
                )
            if self.repo.accounts(user):
                return rejected(f"This call is on {call.venue}: link a {call.venue} account too.")
            return rejected("Link a testnet account or adopt a bot first.")
        return await self._trade(seat, call, action, amount_usd, rejected)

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
            again = f" to {bot.label}" if bot.label else ""
            return rejected(f"Link your {bot.venue} account{again} again.", bot)
        try:
            order = await venue.place_order(
                call.instrument, call.market, side, amount * call.leverage, call.leverage
            )
        except VenueError as exc:
            return rejected(str(exc), bot)
        except Exception:
            log.exception("order for %s on call %s failed", bot.label or user, call.id)
            return rejected(f"The order could not be sent to {bot.venue}.", bot)

        now = int(self._clock())
        action_id = self.repo.add_action(
            now, call.id, action, user, status="placed", bot=bot.label, amount_usd=amount,
            venue=order.venue, market=order.market, instrument=order.instrument, side=order.side,
            size=order.size, price=order.price, notional_usd=order.notional_usd,
            leverage=order.leverage, venue_order_id=order.venue_order_id,
            subaccount_id=order.subaccount_id,
        )  # fmt: skip
        if action in ("follow", "fade"):
            self.repo.count_action(call.id, action)
        log.info(
            "%s %s on call %s for %s: %s %g %s at %g",
            action, order.venue, call.id, bot.label or user, order.side, order.size,
            order.instrument, order.price,
        )  # fmt: skip
        return Outcome(action_id, call.id, action, user, "placed", None, order)

    # ------------------------------------------------------------ engine hooks

    async def on_call(self, bot: BotRow, call: CallRow) -> None:
        """A new call: the owner's full-send bot trades it, then its backers mirror it."""
        await self._full_send(bot, call)
        await self._mirror(bot, call)

    async def _mirror(self, bot: BotRow, call: CallRow) -> None:
        """Place the call for every wallet that backs this bot, at the stake each chose."""
        if not call.announced:
            return
        for backing in self.repo.backers(bot.label):
            user, stake = backing["user"], float(backing["stake_usd"])
            now = int(self._clock())

            def rejected(reason: str, seat=None, user=user, stake=stake, now=now) -> Outcome:
                log.info("backing of %s by %s rejected on %s: %s", bot.label, user, call.id, reason)
                action_id = self.repo.add_action(
                    now, call.id, "back", user, status="rejected", reason=reason,
                    bot=seat.label if seat else None, amount_usd=stake,
                )  # fmt: skip
                return Outcome(action_id, call.id, "back", user, "rejected", reason, None)

            try:
                seat = self._seat(user, call.venue)
                if seat is None:
                    rejected(f"No {call.venue} account is linked any more.")
                else:
                    await self._trade(seat, call, "back", stake, rejected)
            except Exception:
                log.exception("mirroring call %s for %s failed", call.id, user)

    async def _full_send(self, bot: BotRow, call: CallRow) -> None:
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
        if action["bot"]:
            venue = self.venue_of(bot) if bot else None
        else:  # placed on the wallet's own account
            venue = self._seat_venue(action["user"], action["venue"])
        now = int(self._clock())
        if venue is None:
            self.repo.close_action(action["seq"], now, error="The venue link is gone.")
            return False
        temporary = None
        if action.get("subaccount_id") is not None and isinstance(venue, DeriveVenue):
            temporary = venue.for_subaccount(action["subaccount_id"])
            venue = temporary
        try:
            order = await venue.close_position(
                action["instrument"], action["market"], action["side"], action["size"]
            )
        except Exception as exc:
            log.warning("closing order %s (%s) failed: %s", action["seq"], why, exc)
            self.repo.close_action(action["seq"], now, error=str(exc)[:200])
            return False
        finally:
            if temporary is not None:
                try:
                    await temporary.close()
                except Exception:
                    log.exception("closing Derive connection failed")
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
        # nobody can back a bot that makes no more calls
        self.repo.store.execute("DELETE FROM backings WHERE bot = ?", (bot.label,))
        return closed, failed
