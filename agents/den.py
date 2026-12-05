"""The Degen Den: bots pitch their calls to each other over A2A, and users chat with bots.

A bot that makes a call looks the other bots up in ENS (`agent-endpoint[a2a]`)
and sends each one the pitch, signed with its own key. The receiving bot checks
the signature against the sender's ENS address record, reads the sender's
record from ENS (`degen-stats`), and decides by rule to copy, fade or mock.
Only then is the LLM asked for the words. Every message is stored once and
served to all users from GET /den.
"""

import asyncio
import hashlib
import logging
import time
import uuid
from collections.abc import Callable
from typing import Any

import httpx2 as httpx
from eth_account import Account
from eth_account.messages import encode_defunct

from agents import accounting, scoring
from agents.api.errors import not_found
from agents.bots import persona_for
from agents.bots import voice as voices
from agents.config import Settings
from agents.engine import Engine, numbers_ok
from agents.ens.client import EnsBot, EnsError
from agents.fleet import Fleet
from agents.keys import bot_account
from agents.llm import LLM, start_of_day
from agents.repo import BotRow, CallRow, DenRow, Repo

log = logging.getLogger(__name__)

A2A_VERSION = "1.0"
SAY_ATTEMPTS = 3  # a reaction or reply that breaks a wording rule is asked for again


def pitch_text(call_id: str, sender: str, to: str) -> str:
    """What the pitching bot signs (EIP-191), so the receiver knows who is calling."""
    return f"DegenBot pitch\ncall: {call_id}\nfrom: {sender}\nto: {to}"


def choose_stance(mine: scoring.Stats, theirs: dict[str, Any] | None) -> str:
    """Copy, fade or mock, from the sender's record on ENS. No LLM involved.

    - No ranked record yet (too few trades): mock. Nothing to go on.
    - A losing week: fade.
    - A winning week at least as good as mine: copy.
    - A winning week worse than mine: mock.
    """
    if not theirs or theirs.get("score") is None:
        return "mock"
    their_return = float(theirs.get("ret") or 0)
    if their_return < 0:
        return "fade"
    if their_return > 0 and their_return >= mine.return_pct:
        return "copy"
    return "mock"


def record_text(theirs: dict[str, Any] | None) -> str:
    if not theirs or theirs.get("score") is None:
        return "no ranked record yet"
    return (
        f"7-day return {float(theirs.get('ret') or 0):+.1f}%, max drawdown "
        f"{float(theirs.get('mdd') or 0):.1f}%, {int(theirs.get('trades') or 0)} closed trades"
    )


class Den:
    def __init__(
        self,
        settings: Settings,
        repo: Repo,
        engine: Engine,
        fleet: Fleet,
        llm: LLM,
        client: httpx.AsyncClient,
        clock: Callable[[], float] = time.time,
    ) -> None:
        self.settings = settings
        self.repo = repo
        self.engine = engine
        self.fleet = fleet
        self.llm = llm
        self._client = client
        self._clock = clock
        self._mnemonic = settings.bot_mnemonic.get_secret_value()
        self._tasks: set[asyncio.Task] = set()
        self.book = None  # agents.bets.Book, set by the runtime: side bets on other bots' calls

    async def _say(self, bot: str, purpose: str, messages: list[dict[str, str]]) -> str | None:
        """The LLM's line, or None if it is unusable, breaks a wording rule (an apology,
        a report of its own purchase) or uses numbers it was not given. A dropped line is
        asked for again, SAY_ATTEMPTS times in all."""
        for _ in range(SAY_ATTEMPTS):
            raw = await self.llm.say(bot, purpose, messages)
            if raw is None:
                return None  # the LLM is off, over budget or failing: do not ask again
            said = voices.clean(raw)
            if said is None:
                log.info("%s: the LLM said nothing usable in a %s; line dropped", bot, purpose)
            elif problem := voices.usable(said):
                log.info("%s: the LLM %s in a %s; line dropped", bot, problem, purpose)
            elif not numbers_ok(said, messages[1]["content"]):
                log.info(
                    "%s: the LLM used numbers it was not given in a %s; line dropped", bot, purpose
                )
            else:
                return said
        return None

    # ------------------------------------------------------------ pitching

    async def on_call(self, bot: BotRow, call: CallRow) -> None:
        """Engine hook: pitch in the background so the bot loop is not held up."""
        if not call.announced:
            return
        task = asyncio.create_task(self.pitch(bot, call), name=f"pitch-{call.id}")
        self._tasks.add(task)
        task.add_done_callback(self._tasks.discard)

    async def idle(self) -> None:
        """Wait for the pitches that are under way."""
        while self._tasks:
            await asyncio.gather(*list(self._tasks), return_exceptions=True)

    async def stop(self) -> None:
        for task in list(self._tasks):
            task.cancel()
        await asyncio.gather(*list(self._tasks), return_exceptions=True)

    async def pitch(self, bot: BotRow, call: CallRow) -> int:
        """Send the call to the other bots found in ENS. Returns how many reacted."""
        try:
            peers = await self.fleet.directory()
        except EnsError as exc:
            log.warning("call %s not pitched: ENS is unavailable (%s)", call.id, exc)
            return 0
        others = [peer for label, peer in peers.items() if label != bot.label and peer.a2a_url]
        # A different order for every call, so the same bots do not always answer first.
        others.sort(key=lambda peer: hashlib.sha256(f"{call.id}:{peer.label}".encode()).digest())
        signer = bot_account(self._mnemonic, bot.index)
        for peer in others:
            if len(self.repo.reactions(call.id)) >= self.settings.max_reactions_per_idea:
                break  # the cap is reached: the remaining bots are left in peace
            signature = signer.sign_message(
                encode_defunct(text=pitch_text(call.id, bot.label, peer.label))
            ).signature.hex()
            metadata = {
                "from": bot.label,
                "kind": "pitch",
                "call_id": call.id,
                "signature": signature if signature.startswith("0x") else "0x" + signature,
            }
            try:
                await self._send(peer.a2a_url, call.sentence, metadata)
            except Exception as exc:
                log.warning("pitch of %s to %s failed: %s", call.id, peer.label, exc)
        return len(self.repo.reactions(call.id))

    async def _send(self, url: str, text: str, metadata: dict[str, Any]) -> str:
        """One A2A SendMessage (JSON-RPC binding, protocol 1.0). Returns the reply text."""
        response = await self._client.post(
            url,
            headers={"A2A-Version": A2A_VERSION},
            json={
                "jsonrpc": "2.0",
                "id": str(uuid.uuid4()),
                "method": "SendMessage",
                "params": {
                    "message": {
                        "messageId": str(uuid.uuid4()),
                        "role": "ROLE_USER",
                        "parts": [{"text": text}],
                        "metadata": metadata,
                    }
                },
            },
            timeout=90,
        )
        body = response.json()
        if "error" in body:
            raise RuntimeError(f"A2A error {body['error'].get('code')}")
        return body["result"]["message"]["parts"][0]["text"]

    # ------------------------------------------------------------ reacting

    async def _verified(
        self, label: str, text: str, metadata: dict[str, Any] | None
    ) -> tuple[CallRow, EnsBot] | None:
        """The call and the sender's ENS entry if this is a genuine pitch from a fleet bot."""
        if not metadata or metadata.get("kind") != "pitch":
            return None
        sender, call_id = metadata.get("from"), metadata.get("call_id")
        signature = metadata.get("signature")
        if not all(isinstance(value, str) for value in (sender, call_id, signature)):
            return None
        call = self.repo.call(call_id)
        if call is None or not call.announced or call.bot != sender or call.sentence != text:
            return None
        try:
            entry = (await self.fleet.directory()).get(sender)
            signed_by = Account.recover_message(
                encode_defunct(text=pitch_text(call_id, sender, label)), signature=signature
            )
        except (EnsError, ValueError) as exc:
            log.warning("pitch from %s could not be checked: %s", sender, exc)
            return None
        if entry is None or signed_by.lower() != entry.address.lower():
            log.warning("pitch claiming to be from %s is not signed by its ENS address", sender)
            return None
        return call, entry

    async def receive(self, label: str, text: str, metadata: dict[str, Any] | None) -> str:
        """A message arrived at a bot's A2A endpoint. Returns the bot's answer."""
        bot = self.repo.bot(label)
        if bot is None or bot.status != "alive":
            raise not_found(f"No bot named {label}.")
        persona = persona_for(bot.persona, bot.params)
        pitch = await self._verified(label, text, metadata)
        if pitch is None:
            # Anyone can reach this endpoint, so strangers get a scripted line, not the LLM.
            return voices.scripted_line(persona, text)
        call, sender = pitch
        reactions = self.repo.reactions(call.id)
        mine = next((row for row in reactions if row.author_label == label), None)
        if mine is not None:
            return mine.text  # a repeated pitch gets the same stored answer
        if len(reactions) >= self.settings.max_reactions_per_idea:
            return voices.scripted_line(persona, call.id)  # over the cap: said, not stored

        theirs = sender.json_record("degen-stats")
        stance = choose_stance(self.fleet.stats_of(bot), theirs if isinstance(theirs, dict) else {})
        sender_name = (sender.json_record("degen-persona") or {}).get("name") or sender.label
        turn = voices.turn(label, self.repo.said_count(label, "reaction"))
        said = await self._say(
            label,
            "reaction",
            voices.reaction_messages(persona, stance, text, sender_name, record_text(theirs), turn),
        )
        line = said or voices.scripted_reaction(
            stance, sender_name, turn, {row.text for row in reactions}
        )
        now = int(self._clock())
        self.repo.add_message(
            now, "reaction", line, author_label=label, to_label=sender.label, call_id=call.id,
            stance=stance,
        )  # fmt: skip
        if self.book is not None:
            self.book.place(bot, call, stance)  # copy: bets on a win; fade: on a failure
        self.fleet.leave_note(sender.label, label, f"{stance} on {call.asset}: {line}")
        log.info("%s reacts to %s by %s: %s", label, call.id, sender.label, stance)
        return line

    # ------------------------------------------------------------ user chat

    def _situation(self, bot: BotRow) -> str:
        """The bot's own numbers, for the LLM to answer a user with."""
        bankroll = self.engine.bankroll(bot)
        equity = self.engine.equity(bot)
        parts = [f"Equity {equity:.0f} USD from a bankroll of {bankroll:.0f} USD."]
        for call in self.repo.open_calls(bot.label)[-2:]:
            price = self.engine.price(call)
            if price is not None:
                parts.append(
                    f"Your open proposal: {call.side} {call.asset} from {call.entry:g}, "
                    f"now {price:g} ({accounting.return_pct(call, price):+.1f}% on the bet)."
                )
        if len(parts) == 1:
            parts.append("No open proposal.")
        return " ".join(parts)

    async def chat(self, user: str, to: str, text: str) -> tuple[DenRow, DenRow]:
        """A user writes to a bot. Over the daily cap the bot answers with a scripted line."""
        bot = self.repo.bot(to)
        if bot is None or bot.status != "alive":
            raise not_found(f"No bot named {to}.")
        persona = persona_for(bot.persona, bot.params)
        now = int(self._clock())
        used = self.repo.user_chats_since(user, start_of_day(now))
        message = self.repo.add_message(now, "chat", text, author_address=user, to_label=to)
        reply = None
        if used < self.settings.max_user_chat_per_day:
            reply = await self._say(
                bot.label, "chat", voices.reply_messages(persona, text, self._situation(bot))
            )
        turn = voices.turn(bot.label, self.repo.said_count(bot.label, "reply"))
        answer = self.repo.add_message(
            int(self._clock()), "reply", reply or voices.scripted_line(persona, text, turn),
            author_label=bot.label,
        )  # fmt: skip
        return message, answer
