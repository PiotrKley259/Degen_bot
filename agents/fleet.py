"""The fleet and its ENS names.

ENS is the list of bots: at startup the backend reads the fleet from the ENS
service, registers the house bots that are missing, and from then on writes
each bot's changing records (degen-idea, degen-stats, degen-inbox) back.
Every write is a Sepolia transaction paid by the bot's key, so changes are
collected and written at most once per ENS_FLUSH_SECONDS per bot.
"""

import asyncio
import json
import logging
import time
from collections.abc import Callable
from typing import Any

from agents import scoring
from agents.api.errors import ApiError
from agents.bots import CAST, PERSONAS, persona_for
from agents.bots import voice as voices
from agents.bots.base import Persona
from agents.config import Settings
from agents.ens.client import RESERVED_LABELS, Ens, EnsBot, EnsError, Spawn
from agents.keys import bot_address
from agents.repo import BotRow, CallRow, Repo

log = logging.getLogger(__name__)

DIRECTORY_TTL = 60.0
INBOX_NOTES = 5
NOTE_CHARS = 140


def compact(value: Any) -> str:
    return json.dumps(value, separators=(",", ":"))


def context_text(persona: Persona, name: str, a2a_url: str) -> str:
    """The agent-context record (ENSIP-26): who the bot is and how to talk to it."""
    return (
        f"{name} is a DegenBot trading agent: {persona.voice} It trades testnet funds only "
        f"and nothing it says is financial advice. Talk to it over A2A 1.0 at {a2a_url} "
        "(JSON-RPC SendMessage). Its latest idea is in degen-idea and its record in degen-stats."
    )


class Fleet:
    def __init__(
        self,
        settings: Settings,
        repo: Repo,
        ens: Ens,
        equity_of: Callable[[BotRow], float],
        bankroll_of: Callable[[BotRow], float],
        clock: Callable[[], float] = time.time,
    ) -> None:
        self.settings = settings
        self.repo = repo
        self.ens = ens
        self._equity_of = equity_of
        self._bankroll_of = bankroll_of
        self._clock = clock
        self._mnemonic = settings.bot_mnemonic.get_secret_value()
        self._adopting = asyncio.Lock()
        self._directory: dict[str, EnsBot] = {}
        self._directory_at = 0.0
        # label -> record key -> value waiting to be written; inbox writes name their writer.
        self._dirty: dict[str, dict[str, str]] = {}
        self._inbox_writer: dict[str, str] = {}
        self.synced = False
        self.last_error: str | None = None

    # ------------------------------------------------------------ reading ENS

    async def directory(self, fresh: bool = False) -> dict[str, EnsBot]:
        """Live bots by label, as ENS lists them. Cached for a minute."""
        if fresh or self._clock() - self._directory_at > DIRECTORY_TTL:
            listed = await self.ens.list_bots()
            self._directory = {bot.label: bot for bot in listed if bot.status == "alive"}
            self._directory_at = self._clock()
        return self._directory

    def a2a_url(self, label: str) -> str:
        return f"{self.settings.base_url}/a2a/{label}"

    # ------------------------------------------------------------ startup

    async def sync(self) -> bool:
        """Make the local fleet and ENS agree. Returns False when ENS cannot be reached."""
        if not self._mnemonic:
            self.last_error = "BOT_MNEMONIC is not set: no bots will run"
            log.error(self.last_error)
            return False
        try:
            listed = await self.ens.list_bots()
            for ens_bot in listed:
                self._adopt_from_ens(ens_bot)
            known = {bot.label for bot in listed}
            fresh = set()
            # House bots that ENS does not know yet, and that never lived before.
            retired = self.settings.retired_persona_list
            for index, persona in enumerate(CAST):
                if persona.key in retired:
                    continue  # its seat in the cast keeps its key number, and stays empty
                if persona.label not in known and not self.repo.label_taken(persona.label):
                    await self._spawn(
                        persona.label, index, persona(), persona.name, persona.venue, None, None, 0
                    )
                    fresh.add(persona.label)
            # Repeat the spawn for every other live bot: the service only writes what
            # changed, which is how agent-endpoint[a2a] follows PUBLIC_BASE_URL.
            for bot in self.repo.bots():
                if bot.label not in fresh:
                    request = self._spawn_request(bot, persona_for(bot.persona, bot.params))
                    await self.ens.spawn(request)
        except EnsError as exc:
            self.last_error = str(exc)
            log.warning("ENS sync failed, will retry: %s", exc)
            return False
        self.synced, self.last_error = True, None
        self._directory_at = 0.0
        log.info("fleet in sync with ENS: %s", ", ".join(b.label for b in self.repo.bots()))
        return True

    def _adopt_from_ens(self, ens_bot: EnsBot) -> None:
        """Take over a bot that ENS lists and the local database does not have."""
        local = self.repo.bot(ens_bot.label)
        now = int(self._clock())
        if local is not None:
            if ens_bot.status == "dead" and local.status == "alive":
                self.repo.update_bot(local.label, status="dead", died_at=now, updated_at=now)
            return
        persona = ens_bot.json_record("degen-persona") or {}
        key = persona.get("key")
        try:
            index = int(ens_bot.records.get("degen-index", ""))
        except ValueError:
            index = -1
        if key not in PERSONAS or index < 0:
            log.warning("%s is in ENS without a usable persona or index; ignored", ens_bot.name)
            return
        if bot_address(self._mnemonic, index).lower() != ens_bot.address.lower():
            log.error("%s: ENS address is not bot key %d of BOT_MNEMONIC", ens_bot.name, index)
            return
        self.repo.add_bot(
            BotRow(
                label=ens_bot.label,
                index=index,
                display_name=persona.get("name") or PERSONAS[key].name,
                persona=key,
                venue=ens_bot.records.get("degen-venue") or PERSONAS[key].venue,
                address=bot_address(self._mnemonic, index),
                owner=ens_bot.records.get("degen-owner") or None,
                mood=PERSONAS[key].idle_mood,
                params=dict(PERSONAS[key].defaults),
                parent=persona.get("parent"),
                generation=int(persona.get("gen") or 0),
                born_at=now,
                updated_at=now,
            )
        )
        if ens_bot.status == "dead":
            # A grave from before this database existed: kept so that its label and
            # key number are never given out again, and so the graveyard is complete.
            notes = ens_bot.json_record("degen-inbox") or []
            last = notes[-1].get("text", "") if notes and isinstance(notes[-1], dict) else ""
            self.repo.update_bot(
                ens_bot.label, status="dead", died_at=now, epitaph=last,
                state={"ens_name": ens_bot.name},
            )  # fmt: skip
            return
        log.info("%s taken over from ENS (bot key %d)", ens_bot.name, index)

    def _spawn_request(self, bot: BotRow, persona: Persona) -> Spawn:
        url = self.a2a_url(bot.label)
        return Spawn(
            label=bot.label,
            index=bot.index,
            persona=bot.persona,
            venue=bot.venue,
            display_name=bot.display_name,
            context=context_text(persona, bot.display_name, url),
            a2a_url=url,
            owner=bot.owner,
            parent=bot.parent,
        )

    async def _spawn(
        self, label: str, index: int, persona: Persona, display_name: str, venue: str,
        owner: str | None, parent: str | None, generation: int,
        limits: dict[str, Any] | None = None,
    ) -> BotRow:  # fmt: skip
        """Register a bot on ENS, then start it locally. The ENS name comes first."""
        now = int(self._clock())
        bot = BotRow(
            label=label,
            index=index,
            display_name=display_name,
            persona=persona.key,
            venue=venue,
            address=bot_address(self._mnemonic, index),
            owner=owner,
            limits=limits,
            mood=persona.idle_mood,
            params=dict(persona.p),
            parent=parent,
            generation=generation,
            born_at=now,
            updated_at=now,
        )
        spawned = await self.ens.spawn(self._spawn_request(bot, persona))
        if spawned.address.lower() != bot.address.lower():
            raise EnsError(
                502, "address_mismatch",
                f"ENS registered {spawned.address} for bot key {index}, expected {bot.address}",
            )  # fmt: skip
        self.repo.add_bot(bot)
        self._directory_at = 0.0
        log.info("%s registered on ENS as %s (bot key %d)", label, spawned.name, index)
        return bot

    # ------------------------------------------------------------ evolution

    async def retire(self, label: str, epitaph: str) -> str:
        """Move the bot's name under the graveyard. Returns the new ENS name."""
        name = await self.ens.retire(label, epitaph)
        self._dirty.pop(label, None)
        self._inbox_writer.pop(label, None)
        self._directory_at = 0.0
        return name

    async def spawn_child(
        self, parent: BotRow, label: str, display_name: str, params: dict[str, Any]
    ) -> BotRow:
        """A house bot with its parent's personality and venue, and its own parameters."""
        return await self._spawn(
            label, self.repo.next_index(), persona_for(parent.persona, params), display_name,
            parent.venue, None, parent.label, parent.generation + 1,
        )  # fmt: skip

    # ------------------------------------------------------------ adoption

    async def adopt(
        self, user: str, label: str, persona_key: str, venue: str, limits: dict[str, Any],
        display_name: str | None = None, voice: str | None = None,
        assets: list[str] | None = None,
    ) -> BotRow:  # fmt: skip
        """A user's own bot: next free key, an ENS subname, then it starts trading on paper.

        The owner may give it a name, a character in their own words (`voice`) and the
        assets it may trade; the strategy stays the persona's."""
        own: dict[str, Any] = {}
        if voice is not None:
            try:
                own["voice"] = voices.character(voice)
            except ValueError as exc:
                raise ApiError(422, "invalid_request", str(exc)) from exc
        if assets is not None:
            own["assets"] = list(assets)
        if display_name is not None:
            display_name = " ".join(display_name.split())
            if not display_name:
                raise ApiError(422, "invalid_request", "The display name is empty.")
        if not self._mnemonic:
            raise ApiError(503, "not_ready", "The server has no BOT_MNEMONIC; adopting is off.")
        async with self._adopting:  # one at a time: the key number must not be given out twice
            if label in RESERVED_LABELS or self.repo.label_taken(label):
                raise ApiError(409, "label_taken", f"The name {label} is taken.")
            owned = self.repo.bots(owner=user)
            if len(owned) >= self.settings.max_bots_per_user:
                raise ApiError(
                    409, "bot_limit",
                    f"You already have {len(owned)} bot(s); the limit is "
                    f"{self.settings.max_bots_per_user}.",
                )  # fmt: skip
            if persona_key in self.settings.retired_persona_list:
                raise ApiError(
                    422, "invalid_request",
                    f"The {persona_key} personality is retired and cannot be adopted.",
                )  # fmt: skip
            persona = persona_for(persona_key, own)
            named = display_name or f"{label.replace('-', ' ').title()} ({persona.name})"
            try:
                return await self._spawn(
                    label, self.repo.next_index(), persona, named, venue, user, None, 0, limits
                )
            except EnsError as exc:
                if exc.code == "label_taken":
                    raise ApiError(409, "label_taken", f"The name {label} is taken.") from exc
                log.warning("adopting %s failed on ENS: %s", label, exc)
                raise ApiError(
                    503, "not_ready", f"ENS could not register {label} right now: {exc.message}"
                ) from exc

    # ------------------------------------------------------------ writing ENS

    def stats_of(self, bot: BotRow) -> scoring.Stats:
        now = int(self._clock())
        since = now - scoring.WINDOW_SECONDS
        return scoring.compute(
            self.repo.equity_curve(bot.label),
            self._equity_of(bot),
            self._bankroll_of(bot),
            now,
            self.repo.calls_made(bot.label, since),
            self.repo.closed_count(bot.label, since),
        )

    def _idea_record(self, label: str) -> str:
        """The bot's newest open, announced call as degen-idea; empty when it has none."""
        calls = [call for call in self.repo.open_calls(label) if call.announced]
        if not calls:
            return ""
        call = calls[-1]
        return compact(
            {
                "id": call.id,
                "asset": call.asset,
                "side": call.side,
                "lev": call.leverage,
                "entry": call.entry,
                "target": call.target,
                "stop": call.stop,
                "t": call.created_at,
            }  # fmt: skip
        )

    def _mark(self, label: str, key: str, value: str) -> None:
        self._dirty.setdefault(label, {})[key] = value

    def _mark_stats(self, bot: BotRow) -> None:
        self._mark(bot.label, "degen-stats", compact(self.stats_of(bot).record(int(self._clock()))))

    async def on_call(self, bot: BotRow, call: CallRow) -> None:
        if call.announced:
            self._mark(bot.label, "degen-idea", self._idea_record(bot.label))
            self._mark_stats(bot)

    async def on_close(self, bot: BotRow, call: CallRow) -> None:
        self._mark_stats(bot)
        self._mark(bot.label, "degen-idea", self._idea_record(bot.label))

    def leave_note(self, to: str, writer: str, text: str) -> None:
        """A note from one bot in another's degen-inbox, signed on chain by the writer."""
        bot = self.repo.bot(to)
        if bot is None or bot.status != "alive":
            return
        notes = list(bot.state.get("inbox", []))
        notes.append({"from": writer, "text": text[:NOTE_CHARS], "t": int(self._clock())})
        notes = notes[-INBOX_NOTES:]
        self.repo.update_bot(to, state={**bot.state, "inbox": notes})
        self._mark(to, "degen-inbox", compact(notes))
        self._inbox_writer[to] = writer

    def pending(self) -> dict[str, dict[str, str]]:
        return {label: dict(records) for label, records in self._dirty.items()}

    async def flush(self) -> int:
        """Write the collected record changes. Returns how many transactions were asked for."""
        sent = 0
        for label in list(self._dirty):
            records = self._dirty.pop(label)
            inbox = records.pop("degen-inbox", None)
            writer = self._inbox_writer.pop(label, None)
            try:
                if records:
                    await self.ens.patch_records(label, records)
                    sent += 1
                    records = {}
                if inbox is not None and writer:
                    if not self.repo.inbox_granted(label, writer):
                        await self.ens.allow_inbox_writer(label, writer)
                        self.repo.remember_inbox_grant(label, writer)
                    await self.ens.patch_records(label, {"degen-inbox": inbox}, writer=writer)
                    sent += 1
                    inbox = None
            except EnsError as exc:
                self.last_error = str(exc)
                if exc.status == 404:
                    log.warning("%s is not live on ENS; its record changes are dropped", label)
                    continue
                log.warning("writing records of %s failed, will retry: %s", label, exc)
                # Keep what was not written, without overwriting newer values.
                waiting = self._dirty.setdefault(label, {})
                for key, value in records.items():
                    waiting.setdefault(key, value)
                if inbox is not None and writer:
                    waiting.setdefault("degen-inbox", inbox)
                    self._inbox_writer.setdefault(label, writer)
        if sent:
            self._directory_at = 0.0
        return sent

    async def run(self) -> None:
        """Keep trying to sync until ENS answers, then write record changes on a timer."""
        pause = 15.0
        while not await self.sync():
            await asyncio.sleep(pause)
            pause = min(pause * 2, 300.0)
        while True:
            await asyncio.sleep(self.settings.ens_flush_seconds)
            try:
                await self.flush()
            except Exception:
                log.exception("ENS flush failed")

    def status(self) -> dict[str, Any]:
        return {
            "synced": self.synced,
            "last_error": self.last_error,
            "pending_records": sum(len(records) for records in self._dirty.values()),
        }
