"""Settings read from the environment and from .env at the repo root."""

from functools import lru_cache
from pathlib import Path

from pydantic import AliasChoices, Field, SecretStr, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

REPO_ROOT = Path(__file__).resolve().parent.parent

# Project rule: testnets only. The backend refuses to start with any other host.
TESTNET_HOSTS = {
    "binance_spot_base_url": {"https://demo-api.binance.com", "https://testnet.binance.vision"},
    "binance_futures_base_url": {
        "https://demo-fapi.binance.com",
        "https://testnet.binancefuture.com",
    },
    "derive_api_url": {"https://testnet.api.derive.xyz/v3"},
}
DEFAULT_NEWS_FEEDS = (
    "https://www.coindesk.com/arc/outboundfeeds/rss/,"
    "https://cointelegraph.com/rss,"
    "https://decrypt.co/feed"
)


def _split(value: str) -> list[str]:
    return [item.strip() for item in value.split(",") if item.strip()]


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=REPO_ROOT / ".env",
        env_file_encoding="utf-8",
        env_ignore_empty=True,
        extra="ignore",
        populate_by_name=True,
    )

    mock: bool = False
    api_host: str = "127.0.0.1"
    api_port: int = 8000
    cors_origins: str = "http://localhost:3000"
    public_base_url: str = ""
    ens_project_name: str = "degenbots.eth"
    max_bots_per_user: int = 1

    # ENS service (Person B, ens/). ENS_MOCK=1 keeps the fleet in memory instead.
    ens_service_url: str = "http://127.0.0.1:8787"
    ens_service_token: SecretStr = SecretStr("")
    ens_mock: bool = False
    ens_flush_seconds: float = 300  # how often changed records are written to ENS
    # Every so many hours the worst house bot is retired and replaced. 0 turns it off.
    evolution_hours: float = 24
    # Personalities that are switched off: no house bot is started with one and nobody
    # can adopt one. Bots that already have it keep running until they are retired.
    retired_personas: str = "moon"

    # Storage
    database_path: str = "degenbot.db"

    # Market data (public endpoints, no keys)
    price_poll_seconds: float = 30
    watch_assets: str = "BTC,ETH,SOL,DOGE,XRP,BNB,ADA,LINK"
    binance_spot_base_url: str = "https://demo-api.binance.com"
    binance_futures_base_url: str = "https://demo-fapi.binance.com"
    derive_api_url: str = "https://testnet.api.derive.xyz/v3"

    # Posts and news for receipts
    news_feeds: str = DEFAULT_NEWS_FEEDS
    reddit_client_id: str = ""
    reddit_client_secret: str = ""
    cryptopanic_token: str = ""

    # Bots
    bot_mnemonic: SecretStr = SecretStr("")
    house_bankroll_usd: float = 1000.0

    # LLM: open-weight models on Hugging Face Inference Providers.
    # HF_MODEL is "<repo>" or "<repo>:<provider>".
    hf_token: SecretStr = Field(
        default=SecretStr(""), validation_alias=AliasChoices("HF_TOKEN", "HUGGING_FACE_TOKEN")
    )
    hf_model: str = "meta-llama/Llama-3.1-8B-Instruct:deepinfra"
    hf_price_input_per_m: float | None = None
    hf_price_output_per_m: float | None = None
    max_ideas_per_bot_hour: int = 2
    max_reactions_per_idea: int = 3
    side_bet_pct: float = 1.0  # of the bettor's bankroll; 0 turns side bets off
    max_user_chat_per_day: int = 10
    daily_llm_budget_usd: float = 1.0
    # Bearer token for /admin/*. Empty: only calls from this machine are answered.
    admin_token: SecretStr = SecretStr("")

    # The operator's own testnet accounts, used only by the venue integration tests.
    binance_api_key: SecretStr = SecretStr("")
    binance_secret_key: SecretStr = SecretStr("")
    wallet: str = ""
    derive_subaccount_id: int | None = None
    derive_test_bot_index: int = 0
    derive_test_instrument: str = "ETH-PERP"

    @model_validator(mode="after")
    def _testnets_only(self) -> "Settings":
        for name, allowed in TESTNET_HOSTS.items():
            value = getattr(self, name).rstrip("/")
            if value not in allowed:
                raise ValueError(f"{name.upper()} must be a testnet URL, one of {sorted(allowed)}")
            object.__setattr__(self, name, value)
        return self

    @property
    def base_url(self) -> str:
        """Where other agents reach this backend: the root of the A2A endpoints."""
        return (self.public_base_url or f"http://{self.api_host}:{self.api_port}").rstrip("/")

    @property
    def cors_origin_list(self) -> list[str]:
        return _split(self.cors_origins)

    @property
    def retired_persona_list(self) -> list[str]:
        return [key.lower() for key in _split(self.retired_personas)]

    @property
    def watch_asset_list(self) -> list[str]:
        return [asset.upper() for asset in _split(self.watch_assets)]

    @property
    def news_feed_list(self) -> list[str]:
        return _split(self.news_feeds)

    @property
    def database_file(self) -> Path | str:
        if self.database_path == ":memory:":
            return self.database_path
        path = Path(self.database_path)
        return path if path.is_absolute() else REPO_ROOT / path


@lru_cache
def get_settings() -> Settings:
    return Settings()
