"""Posts and headlines that back a call: Reddit, CryptoPanic, then news RSS.

What works without any account (checked 2026-12-04):
- News RSS feeds: yes.
- Reddit: its JSON API answers 403 and its RSS answers 429 to anonymous
  clients, so Reddit needs a free "script" app (REDDIT_CLIENT_ID and
  REDDIT_CLIENT_SECRET, https://www.reddit.com/prefs/apps).
- CryptoPanic: needs CRYPTOPANIC_TOKEN. Its response shape here is written
  from memory of the developer API and has not been checked against the live
  service, because no token was available.

Every source may fail; the finder then moves on to the next one.
"""

import logging
import re
import time
import xml.etree.ElementTree as ET
from datetime import UTC, datetime, timedelta
from email.utils import parsedate_to_datetime
from urllib.parse import urlparse

import httpx2 as httpx

from agents.data.http import get_json, request
from agents.data.types import Post, SourceError

log = logging.getLogger(__name__)

# Names that identify an asset in a headline. Tickers match in upper case only,
# so the English words "link", "sol" or "ada" do not count.
ASSET_NAMES = {
    "BTC": ["bitcoin"],
    "ETH": ["ethereum", "ether"],
    "SOL": ["solana"],
    "DOGE": ["dogecoin", "doge"],
    "XRP": ["ripple"],
    "BNB": ["binance coin"],
    "ADA": ["cardano"],
    "LINK": ["chainlink"],
}
SUBREDDITS = "CryptoCurrency+CryptoMarkets+Bitcoin+ethtrader+solana+dogecoin"
MAX_AGE = timedelta(hours=48)
ATOM = "{http://www.w3.org/2005/Atom}"


def mentions(asset: str, text: str) -> bool:
    if re.search(rf"\b{re.escape(asset)}\b", text):
        return True
    names = ASSET_NAMES.get(asset, [])
    return any(re.search(rf"\b{re.escape(name)}\b", text, re.IGNORECASE) for name in names)


def _fresh(post: Post) -> bool:
    return datetime.now(UTC) - post.published_at <= MAX_AGE


def _aware(moment: datetime) -> datetime:
    return moment if moment.tzinfo else moment.replace(tzinfo=UTC)


# ---------------------------------------------------------------- news RSS


def parse_feed(xml: str, feed_url: str) -> list[Post]:
    """Headlines of an RSS 2.0 or Atom document. Items that lack a field are skipped."""
    try:
        root = ET.fromstring(xml)
    except ET.ParseError as exc:
        raise SourceError(f"{feed_url}: not XML") from exc
    source = urlparse(feed_url).hostname or feed_url
    source = source.removeprefix("www.")
    posts = []
    for item in root.iter("item"):
        title, link, date = item.findtext("title"), item.findtext("link"), item.findtext("pubDate")
        if not (title and link and date):
            continue
        try:
            published = _aware(parsedate_to_datetime(date.strip()))
        except (TypeError, ValueError):
            continue
        posts.append(Post("news", title.strip(), link.strip(), source, published))
    for entry in root.iter(f"{ATOM}entry"):
        title = entry.findtext(f"{ATOM}title")
        link = entry.find(f"{ATOM}link")
        date = entry.findtext(f"{ATOM}updated") or entry.findtext(f"{ATOM}published")
        if not (title and link is not None and link.get("href") and date):
            continue
        try:
            published = _aware(datetime.fromisoformat(date.strip().replace("Z", "+00:00")))
        except ValueError:
            continue
        posts.append(Post("news", title.strip(), link.get("href"), source, published))
    return posts


class NewsFeeds:
    """Headlines from RSS feeds, fetched at most once per ttl for all bots."""

    def __init__(self, client: httpx.AsyncClient, feeds: list[str], ttl: float = 600) -> None:
        self._client = client
        self._feeds = feeds
        self._ttl = ttl
        self._cache: list[Post] = []
        self._fetched_at = 0.0

    async def headlines(self) -> list[Post]:
        if self._cache and time.monotonic() - self._fetched_at < self._ttl:
            return self._cache
        posts: list[Post] = []
        for feed in self._feeds:
            try:
                response = await request(self._client, "GET", feed)
                posts += parse_feed(response.text, feed)
            except SourceError as exc:
                log.warning("news feed failed: %s", exc)
        if posts:
            self._cache = sorted(posts, key=lambda post: post.published_at, reverse=True)
            self._fetched_at = time.monotonic()
        return self._cache

    async def for_asset(self, asset: str) -> Post | None:
        for post in await self.headlines():
            if _fresh(post) and mentions(asset, post.title):
                return post
        return None


# ---------------------------------------------------------------- CryptoPanic


class CryptoPanic:
    URL = "https://cryptopanic.com/api/developer/v2/posts/"

    def __init__(self, client: httpx.AsyncClient, token: str) -> None:
        self._client = client
        self._token = token

    async def for_asset(self, asset: str) -> Post | None:
        if not self._token:
            return None
        body = await get_json(
            self._client,
            self.URL,
            params={
                "auth_token": self._token,
                "currencies": asset,
                "kind": "news",
                "public": "true",
            },
        )
        results = body.get("results") if isinstance(body, dict) else None
        if not isinstance(results, list):
            raise SourceError("cryptopanic: unexpected payload")
        for row in results:
            url = row.get("original_url") or row.get("url")
            title, date = row.get("title"), row.get("published_at")
            if not (url and title and date):
                continue
            try:
                published = _aware(datetime.fromisoformat(date.replace("Z", "+00:00")))
            except ValueError:
                continue
            source = (row.get("source") or {}).get("title") or "CryptoPanic"
            post = Post("news", title, url, source, published)
            if _fresh(post):
                return post
        return None


# ---------------------------------------------------------------- Reddit


class Reddit:
    """Application-only OAuth (client credentials), read-only search."""

    TOKEN_URL = "https://www.reddit.com/api/v1/access_token"
    SEARCH_URL = f"https://oauth.reddit.com/r/{SUBREDDITS}/search"

    def __init__(self, client: httpx.AsyncClient, client_id: str, client_secret: str) -> None:
        self._client = client
        self._id = client_id
        self._secret = client_secret
        self._token = ""
        self._token_expires = 0.0

    @property
    def configured(self) -> bool:
        return bool(self._id and self._secret)

    async def _access_token(self) -> str:
        if self._token and time.monotonic() < self._token_expires:
            return self._token
        response = await request(
            self._client,
            "POST",
            self.TOKEN_URL,
            auth=httpx.BasicAuth(self._id, self._secret),
            data={"grant_type": "client_credentials"},
        )
        body = response.json()
        if "access_token" not in body:
            raise SourceError("reddit: no access token in the response")
        self._token = body["access_token"]
        self._token_expires = time.monotonic() + float(body.get("expires_in", 3600)) - 60
        return self._token

    async def for_asset(self, asset: str) -> Post | None:
        if not self.configured:
            return None
        query = (ASSET_NAMES.get(asset) or [asset])[0]
        body = await get_json(
            self._client,
            self.SEARCH_URL,
            params={"q": query, "restrict_sr": "1", "sort": "top", "t": "day", "limit": "15"},
            headers={"Authorization": f"Bearer {await self._access_token()}"},
        )
        try:
            children = body["data"]["children"]
        except (KeyError, TypeError) as exc:
            raise SourceError("reddit: unexpected payload") from exc
        for child in children:
            data = child.get("data", {})
            title, permalink = data.get("title"), data.get("permalink")
            if not (title and permalink) or data.get("over_18") or data.get("stickied"):
                continue
            if not mentions(asset, title):
                continue
            post = Post(
                kind="reddit",
                title=title,
                url=f"https://www.reddit.com{permalink}",
                source=data.get("subreddit_name_prefixed") or "reddit",
                published_at=datetime.fromtimestamp(float(data.get("created_utc", 0)), UTC),
            )
            if _fresh(post):
                return post
        return None


# ---------------------------------------------------------------- finder


class PostFinder:
    """One real post or headline for an asset, or None if every source has nothing."""

    def __init__(self, reddit: Reddit, cryptopanic: CryptoPanic, news: NewsFeeds) -> None:
        self._sources = [("reddit", reddit), ("cryptopanic", cryptopanic), ("news", news)]

    async def find(self, asset: str) -> Post | None:
        for name, source in self._sources:
            try:
                post = await source.for_asset(asset)
            except SourceError as exc:
                log.warning("%s failed for %s: %s", name, asset, exc)
                continue
            if post is not None:
                return post
        return None
