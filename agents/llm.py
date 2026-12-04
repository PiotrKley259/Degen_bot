"""The one place that talks to the LLM.

Open-weight models on Hugging Face Inference Providers, called through
huggingface_hub. Every call has a timeout and retries, is logged with its
tokens and estimated cost, and stops being made once the daily budget is
spent; callers then fall back to scripted lines.
"""

import asyncio
import logging
import time
from collections.abc import Awaitable, Callable
from datetime import UTC, datetime

import httpx2 as httpx
from huggingface_hub import AsyncInferenceClient

from agents.config import Settings
from agents.repo import Repo

log = logging.getLogger(__name__)

ROUTER_MODELS_URL = "https://router.huggingface.co/v1/models"
# Used only when the router lists no price for the model: the build plan's estimate.
FALLBACK_PRICE_PER_M = (0.02, 0.05)
TIMEOUT_SECONDS = 30.0
ATTEMPTS = 3

# (model, provider, messages, max_tokens, temperature) -> (text, input tokens, output tokens)
Completer = Callable[
    [str, str | None, list[dict[str, str]], int, float], Awaitable[tuple[str | None, int, int]]
]


def split_model(spec: str) -> tuple[str, str | None]:
    """ "repo:provider" -> (repo, provider); a bare repo lets Hugging Face pick the provider."""
    repo, _, provider = spec.partition(":")
    return repo, provider or None


def start_of_day(now: float) -> int:
    moment = datetime.fromtimestamp(now, UTC)
    return int(moment.replace(hour=0, minute=0, second=0, microsecond=0).timestamp())


def hf_completer(token: str) -> Completer:
    async def complete(model, provider, messages, max_tokens, temperature):
        client = AsyncInferenceClient(
            provider=provider or "auto", api_key=token, timeout=TIMEOUT_SECONDS
        )
        response = await client.chat_completion(
            model=model, messages=messages, max_tokens=max_tokens, temperature=temperature
        )
        usage = response.usage
        return (
            response.choices[0].message.content,
            int(getattr(usage, "prompt_tokens", 0) or 0),
            int(getattr(usage, "completion_tokens", 0) or 0),
        )

    return complete


async def router_price(
    client: httpx.AsyncClient, token: str, model: str, provider: str | None
) -> tuple[float, float] | None:
    """USD per million input and output tokens, as the Hugging Face router lists them."""
    try:
        response = await client.get(
            ROUTER_MODELS_URL, headers={"Authorization": f"Bearer {token}"}, timeout=20
        )
        response.raise_for_status()
        for entry in response.json().get("data", []):
            if entry.get("id") != model:
                continue
            for offer in entry.get("providers", []):
                pricing = offer.get("pricing") or {}
                if offer.get("provider") == provider and "input" in pricing:
                    return float(pricing["input"]), float(pricing["output"])
    except (httpx.HTTPError, ValueError, TypeError, KeyError) as exc:
        log.warning("could not read model prices from the router: %r", exc)
    return None


class LLM:
    def __init__(
        self,
        settings: Settings,
        repo: Repo,
        completer: Completer | None = None,
        http: httpx.AsyncClient | None = None,
        clock: Callable[[], float] = time.time,
        retry_pause: float = 1.5,
    ) -> None:
        token = settings.hf_token.get_secret_value()
        self._token = token
        self._repo = repo
        self._model, self._provider = split_model(settings.hf_model)
        self._spec = settings.hf_model
        self._complete = completer or (hf_completer(token) if token else None)
        self._http = http
        self._clock = clock
        self._retry_pause = retry_pause
        self._budget = settings.daily_llm_budget_usd
        self._warned_on_day = -1
        self._price: tuple[float, float] | None = None
        if settings.hf_price_input_per_m is not None and settings.hf_price_output_per_m is not None:
            self._price = (settings.hf_price_input_per_m, settings.hf_price_output_per_m)

    @property
    def enabled(self) -> bool:
        return self._complete is not None and bool(self._model)

    @property
    def model(self) -> str:
        return self._spec

    async def _prices(self) -> tuple[float, float]:
        if self._price is None:
            found = None
            if self._http is not None and self._token:
                found = await router_price(self._http, self._token, self._model, self._provider)
            if found is None:
                log.warning(
                    "no listed price for %s; cost estimates use %s USD per million tokens",
                    self._spec, FALLBACK_PRICE_PER_M,
                )  # fmt: skip
            self._price = found or FALLBACK_PRICE_PER_M
        return self._price

    def spent_today(self) -> float:
        return self._repo.llm_cost_since(start_of_day(self._clock()))

    def over_budget(self) -> bool:
        return self.spent_today() >= self._budget

    async def say(
        self,
        bot: str | None,
        purpose: str,
        messages: list[dict[str, str]],
        max_tokens: int = 120,
        temperature: float = 0.9,
    ) -> str | None:
        """One completion, or None when the LLM is off, over budget or failing."""
        if not self.enabled:
            return None
        day = start_of_day(self._clock())
        if self.over_budget():
            if self._warned_on_day != day:
                self._warned_on_day = day
                log.warning(
                    "daily LLM budget of %.2f USD is spent; bots use scripted lines until "
                    "midnight UTC", self._budget,
                )  # fmt: skip
            return None

        price_in, price_out = await self._prices()
        for attempt in range(1, ATTEMPTS + 1):
            try:
                text, tokens_in, tokens_out = await asyncio.wait_for(
                    self._complete(self._model, self._provider, messages, max_tokens, temperature),
                    TIMEOUT_SECONDS,
                )
            except Exception as exc:
                log.warning("LLM call %s failed (attempt %d): %r", purpose, attempt, exc)
                self._repo.log_llm(int(self._clock()), bot, purpose, self._spec, 0, 0, 0.0, False)
                if attempt < ATTEMPTS:
                    await asyncio.sleep(self._retry_pause * attempt)
                continue
            cost = (tokens_in * price_in + tokens_out * price_out) / 1_000_000
            self._repo.log_llm(
                int(self._clock()), bot, purpose, self._spec, tokens_in, tokens_out, cost, True
            )
            log.info(
                "llm %s bot=%s model=%s in=%d out=%d cost=%.6f USD",
                purpose, bot, self._spec, tokens_in, tokens_out, cost,
            )  # fmt: skip
            if self.over_budget():
                log.warning("daily LLM budget of %.2f USD has just been reached", self._budget)
            return text
        return None
