"""The ENS service as the backend sees it: spawn, list, update records, retire.

The real client speaks HTTP to the service in ens/ (shared/ens/ is the
contract). `FakeEns` keeps the same behaviour in memory; it is used by tests
and behind ENS_MOCK=1, for working without the service and without Sepolia.
"""

import json
from abc import ABC, abstractmethod
from dataclasses import dataclass, field
from typing import Any

import httpx2 as httpx

from agents.keys import bot_address

A2A_KEY = "agent-endpoint[a2a]"
WRITABLE = {"degen-status", "degen-stats", "degen-idea", "degen-inbox"}
RESERVED_LABELS = {"graveyard", "canary"}


class EnsError(Exception):
    def __init__(self, status: int, code: str, message: str) -> None:
        super().__init__(f"ENS service {status} {code}: {message}")
        self.status = status
        self.code = code
        self.message = message


@dataclass
class EnsBot:
    label: str
    name: str
    address: str
    status: str  # alive | dead
    records: dict[str, str] = field(default_factory=dict)
    resolver: str | None = None
    agent_id: str | None = None
    data: dict[str, str] = field(default_factory=dict)

    @property
    def a2a_url(self) -> str | None:
        return self.records.get(A2A_KEY) or None

    def json_record(self, key: str) -> Any:
        """A record that holds JSON, or None when it is empty or broken."""
        try:
            return json.loads(self.records.get(key) or "null")
        except ValueError:
            return None


@dataclass(frozen=True)
class Spawn:
    """POST /bots of the ENS service (shared/ens/bots.post.request.schema.json)."""

    label: str
    index: int
    persona: str
    venue: str
    display_name: str
    context: str
    a2a_url: str
    owner: str | None = None
    parent: str | None = None

    def body(self) -> dict[str, Any]:
        return {
            "label": self.label,
            "index": self.index,
            "persona": self.persona,
            "venue": self.venue,
            "display_name": self.display_name,
            "owner": self.owner,
            "parent": self.parent,
            "context": self.context,
            "a2a_url": self.a2a_url,
        }


@dataclass(frozen=True)
class Spawned:
    label: str
    name: str
    address: str
    index: int
    agent_id: str | None


class Ens(ABC):
    @abstractmethod
    async def list_bots(self) -> list[EnsBot]:
        """Live bots, then retired ones."""

    @abstractmethod
    async def spawn(self, request: Spawn) -> Spawned:
        """Register the subname and write its records. Safe to repeat for the same index."""

    @abstractmethod
    async def patch_records(
        self, label: str, records: dict[str, str], writer: str | None = None
    ) -> None: ...

    @abstractmethod
    async def allow_inbox_writer(self, label: str, writer: str) -> None: ...

    @abstractmethod
    async def retire(self, label: str, epitaph: str | None = None) -> str:
        """Move the bot to the graveyard. Returns its new name."""


class HttpEns(Ens):
    def __init__(self, client: httpx.AsyncClient, base_url: str, token: str = "") -> None:
        self._client = client
        self._base = base_url.rstrip("/")
        self._headers = {"Authorization": f"Bearer {token}"} if token else {}

    async def _call(self, method: str, path: str, body: Any = None, timeout: float = 60) -> Any:
        try:
            response = await self._client.request(
                method, self._base + path, json=body, headers=self._headers, timeout=timeout
            )
        except httpx.HTTPError as exc:
            raise EnsError(503, "unreachable", f"{type(exc).__name__} at {self._base}") from exc
        try:
            payload = response.json()
        except ValueError as exc:
            raise EnsError(response.status_code, "bad_response", "not JSON") from exc
        if response.status_code >= 400:
            error = payload.get("error", {}) if isinstance(payload, dict) else {}
            raise EnsError(
                response.status_code,
                str(error.get("code", "error")),
                str(error.get("message", "request failed")),
            )
        return payload

    async def list_bots(self) -> list[EnsBot]:
        payload = await self._call("GET", "/bots")
        return [
            EnsBot(
                label=bot["label"],
                name=bot["name"],
                address=bot["address"],
                status=bot["status"],
                records=bot.get("records", {}),
                resolver=bot.get("resolver"),
                agent_id=bot.get("agent_id"),
                data=bot.get("data", {}),
            )
            for bot in payload["bots"]
        ]

    async def spawn(self, request: Spawn) -> Spawned:
        # A spawn waits for three to four Sepolia blocks, and the service does one at a time.
        payload = await self._call("POST", "/bots", request.body(), timeout=420)
        return Spawned(
            payload["label"],
            payload["name"],
            payload["address"],
            int(payload["index"]),
            payload.get("agent_id"),
        )

    async def patch_records(
        self, label: str, records: dict[str, str], writer: str | None = None
    ) -> None:
        body: dict[str, Any] = {"records": records}
        if writer:
            body["writer"] = writer
        await self._call("PATCH", f"/bots/{label}/records", body, timeout=180)

    async def allow_inbox_writer(self, label: str, writer: str) -> None:
        await self._call("POST", f"/bots/{label}/inbox-writers", {"writer": writer}, timeout=180)

    async def retire(self, label: str, epitaph: str | None = None) -> str:
        body = {"epitaph": epitaph[:140]} if epitaph else {}
        payload = await self._call("POST", f"/bots/{label}/retire", body, timeout=300)
        return payload["name"]


class FakeEns(Ens):
    """An in-memory stand-in with the service's rules. Nothing touches a chain."""

    def __init__(self, project: str, mnemonic: str) -> None:
        self.project = project
        self._mnemonic = mnemonic
        self.bots: dict[str, EnsBot] = {}
        self.grants: set[tuple[str, str]] = set()  # (label, writer)
        self.writes: list[tuple[str, dict[str, str], str | None]] = []
        self.down = False

    def _check(self) -> None:
        if self.down:
            raise EnsError(503, "unreachable", "the fake service is switched off")

    def _live(self, label: str) -> EnsBot:
        bot = self.bots.get(label)
        if bot is None or bot.status != "alive":
            raise EnsError(404, "not_found", f"{label} is not in the live fleet")
        return bot

    async def list_bots(self) -> list[EnsBot]:
        self._check()
        ordered = sorted(self.bots.values(), key=lambda bot: bot.status != "alive")
        return [
            EnsBot(b.label, b.name, b.address, b.status, dict(b.records), b.resolver, b.agent_id)
            for b in ordered
        ]

    async def spawn(self, request: Spawn) -> Spawned:
        self._check()
        if request.label in RESERVED_LABELS:
            raise EnsError(400, "invalid_request", f"{request.label} is reserved")
        existing = self.bots.get(request.label)
        if existing is not None:
            if existing.records["degen-index"] != str(request.index):
                raise EnsError(409, "label_taken", f"{existing.name} belongs to another bot key")
            # Like the service, a repeated spawn brings the spawn-time records up to date.
            existing.records.update(
                {
                    "agent-context": request.context,
                    A2A_KEY: request.a2a_url,
                    "degen-owner": request.owner or "",
                }
            )
            return Spawned(
                existing.label, existing.name, existing.address, request.index, existing.agent_id
            )
        if any(bot.records["degen-index"] == str(request.index) for bot in self.bots.values()):
            raise EnsError(409, "index_taken", f"bot key {request.index} serves another name")
        generation = 0
        if request.parent and request.parent in self.bots:
            parent = self.bots[request.parent].json_record("degen-persona") or {}
            generation = int(parent.get("gen", 0)) + 1
        persona = {
            "key": request.persona,
            "name": request.display_name,
            "gen": generation,
            "parent": request.parent,
        }
        agent_id = str(100 + request.index)
        bot = EnsBot(
            label=request.label,
            name=f"{request.label}.{self.project}",
            address=bot_address(self._mnemonic, request.index),
            status="alive",
            agent_id=agent_id,
            records={
                "agent-context": request.context,
                A2A_KEY: request.a2a_url,
                "degen-persona": json.dumps(persona, separators=(",", ":")),
                "degen-venue": request.venue,
                "degen-index": str(request.index),
                "degen-owner": request.owner or "",
                "degen-agent-id": agent_id,
                "degen-status": "alive",
                "degen-stats": "",
                "degen-idea": "",
                "degen-inbox": "[]",
            },
        )
        self.bots[bot.label] = bot
        return Spawned(bot.label, bot.name, bot.address, request.index, agent_id)

    async def patch_records(
        self, label: str, records: dict[str, str], writer: str | None = None
    ) -> None:
        self._check()
        bot = self._live(label)
        if not records or set(records) - WRITABLE:
            raise EnsError(400, "invalid_request", "only the four degen-* records can be written")
        if writer:
            self._live(writer)
            if set(records) != {"degen-inbox"} or (label, writer) not in self.grants:
                raise EnsError(403, "not_allowed", f"{writer} may not write that on {bot.name}")
        bot.records.update(records)
        self.writes.append((label, dict(records), writer))

    async def allow_inbox_writer(self, label: str, writer: str) -> None:
        self._check()
        self._live(label)
        self._live(writer)
        if writer == label:
            raise EnsError(400, "invalid_request", "a bot already writes its own inbox")
        self.grants.add((label, writer))

    async def retire(self, label: str, epitaph: str | None = None) -> str:
        self._check()
        bot = self._live(label)
        bot.status = "dead"
        bot.records["degen-status"] = "dead"
        if epitaph:
            notes = bot.json_record("degen-inbox") or []
            notes.append({"from": label, "text": epitaph[:140], "t": 0})
            bot.records["degen-inbox"] = json.dumps(notes[-5:], separators=(",", ":"))
        bot.name = f"{label}.graveyard.{self.project}"
        return bot.name
