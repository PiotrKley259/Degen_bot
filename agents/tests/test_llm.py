"""The LLM wrapper: cost log, retries, daily budget. No real model is called."""

import httpx2 as httpx
import pytest

from agents.config import Settings
from agents.db import Store
from agents.llm import LLM, router_price, split_model, start_of_day
from agents.repo import Repo

pytestmark = pytest.mark.anyio
MESSAGES = [{"role": "user", "content": "hi"}]
DAY = 1_800_000_000 - 1_800_000_000 % 86400


class Clock:
    def __init__(self, now=DAY + 3600.0):
        self.now = now

    def __call__(self):
        return self.now


class Model:
    """A completer that fails `failures` times, then answers."""

    def __init__(self, failures=0):
        self.failures = failures
        self.calls = []

    async def __call__(self, model, provider, messages, max_tokens, temperature):
        self.calls.append((model, provider, max_tokens, temperature))
        if self.failures > 0:
            self.failures -= 1
            raise TimeoutError("provider is slow")
        return "a line", 1000, 500


@pytest.fixture
def repo():
    store = Store(":memory:")
    yield Repo(store)
    store.close()


def make(repo, model, clock=None, **overrides):
    settings = Settings(
        _env_file=None,
        hf_token="hf_test",
        hf_model="org/model:prov",
        hf_price_input_per_m=0.02,
        hf_price_output_per_m=0.04,
        **overrides,
    )
    return LLM(settings, repo, completer=model, clock=clock or Clock(), retry_pause=0)


def rows(repo):
    return [tuple(r) for r in repo.store.query(
        "SELECT bot, purpose, model, input_tokens, output_tokens, cost_usd, ok FROM llm_calls"
    )]  # fmt: skip


def test_model_spec_and_day_start():
    assert split_model("org/model:prov") == ("org/model", "prov")
    assert split_model("org/model") == ("org/model", None)
    assert start_of_day(DAY + 5000) == DAY


async def test_every_call_is_logged_with_tokens_and_cost(repo):
    model = Model()
    llm = make(repo, model)
    assert await llm.say("chad", "call", MESSAGES, max_tokens=50, temperature=0.5) == "a line"
    assert model.calls == [("org/model", "prov", 50, 0.5)]
    assert rows(repo) == [("chad", "call", "org/model:prov", 1000, 500, pytest.approx(4e-5), 1)]
    assert llm.spent_today() == pytest.approx(4e-5)
    totals = repo.llm_totals(DAY)
    assert totals[0]["bot"] == "chad" and totals[0]["requests"] == 1 and totals[0]["failed"] == 0


async def test_failures_are_retried_and_logged(repo):
    llm = make(repo, Model(failures=2))
    assert await llm.say("dave", "call", MESSAGES) == "a line"
    assert [row[-1] for row in rows(repo)] == [0, 0, 1]

    model = Model(failures=99)
    llm = make(repo, model)
    assert await llm.say("dave", "call", MESSAGES) is None
    assert len(model.calls) == 3  # it gives up after three attempts


async def test_no_calls_once_the_daily_budget_is_spent(repo, caplog):
    clock, model = Clock(), Model()
    llm = make(repo, model, clock, daily_llm_budget_usd=0.00005)
    assert await llm.say("chad", "call", MESSAGES) == "a line"  # 0.00004 spent
    assert await llm.say("chad", "call", MESSAGES) == "a line"  # 0.00008: over
    assert "budget" in caplog.text
    assert llm.over_budget()
    assert await llm.say("chad", "call", MESSAGES) is None
    assert len(model.calls) == 2

    clock.now += 86400  # a new UTC day
    assert not llm.over_budget()
    assert await llm.say("chad", "call", MESSAGES) == "a line"


async def test_without_a_token_the_llm_is_off(repo):
    llm = LLM(Settings(_env_file=None), repo)
    assert not llm.enabled
    assert await llm.say("chad", "call", MESSAGES) is None
    assert rows(repo) == []


def test_the_token_is_read_under_both_names_and_stays_out_of_repr(monkeypatch):
    monkeypatch.setenv("HUGGING_FACE_TOKEN", "hf_secret_value")
    settings = Settings(_env_file=None)
    assert settings.hf_token.get_secret_value() == "hf_secret_value"
    assert "hf_secret_value" not in repr(settings)
    monkeypatch.setenv("HF_TOKEN", "hf_other")
    assert Settings(_env_file=None).hf_token.get_secret_value() == "hf_other"


async def test_prices_come_from_the_router_listing():
    listing = {
        "data": [
            {"id": "org/other", "providers": [{"provider": "prov", "pricing": {"input": 9}}]},
            {
                "id": "org/model",
                "providers": [
                    {"provider": "else", "pricing": {"input": 1, "output": 2}},
                    {"provider": "prov", "pricing": {"input": 0.02, "output": 0.04}},
                ],
            },
        ]
    }

    def handler(request):
        assert request.headers["Authorization"] == "Bearer hf_test"
        return httpx.Response(200, json=listing)

    async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as client:
        assert await router_price(client, "hf_test", "org/model", "prov") == (0.02, 0.04)
        assert await router_price(client, "hf_test", "org/model", "nobody") is None

    async with httpx.AsyncClient(
        transport=httpx.MockTransport(lambda r: httpx.Response(500))
    ) as client:
        assert await router_price(client, "hf_test", "org/model", "prov") is None
