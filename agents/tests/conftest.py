import pytest
from fastapi.testclient import TestClient

from agents.app import create_app
from agents.config import Settings
from agents.tests.helpers import Signer


def _settings(**overrides) -> Settings:
    # _env_file=None keeps the developer's .env out of the tests.
    defaults = {"database_path": ":memory:", "retired_personas": ""}  # the full cast
    return Settings(_env_file=None, **{**defaults, **overrides})


@pytest.fixture
def client() -> TestClient:
    """A fresh MOCK=1 app per test, so state changes do not leak between tests."""
    return TestClient(create_app(_settings(mock=True)))


@pytest.fixture
def live_client() -> TestClient:
    return TestClient(create_app(_settings(mock=False)))


@pytest.fixture
def make_client():
    def make(**overrides) -> TestClient:
        return TestClient(create_app(_settings(**overrides)))

    return make


@pytest.fixture(scope="session")
def alice() -> Signer:
    return Signer(0)


@pytest.fixture(scope="session")
def bob() -> Signer:
    return Signer(1)


@pytest.fixture
def anyio_backend():
    return "asyncio"
