"""Settings read from the environment and from .env at the repo root."""

from functools import lru_cache
from pathlib import Path

from pydantic import model_validator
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
    )

    mock: bool = False
    api_host: str = "127.0.0.1"
    api_port: int = 8000
    cors_origins: str = "http://localhost:3000"
    public_base_url: str = ""
    ens_project_name: str = "degenbot.eth"
    max_bots_per_user: int = 1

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

    @model_validator(mode="after")
    def _testnets_only(self) -> "Settings":
        for name, allowed in TESTNET_HOSTS.items():
            value = getattr(self, name).rstrip("/")
            if value not in allowed:
                raise ValueError(f"{name.upper()} must be a testnet URL, one of {sorted(allowed)}")
            object.__setattr__(self, name, value)
        return self

    @property
    def cors_origin_list(self) -> list[str]:
        return _split(self.cors_origins)

    @property
    def watch_asset_list(self) -> list[str]:
        return [asset.upper() for asset in _split(self.watch_assets)]

    @property
    def news_feed_list(self) -> list[str]:
        return _split(self.news_feeds)

    @property
    def database_file(self) -> Path:
        path = Path(self.database_path)
        return path if path.is_absolute() else REPO_ROOT / path


@lru_cache
def get_settings() -> Settings:
    return Settings()
