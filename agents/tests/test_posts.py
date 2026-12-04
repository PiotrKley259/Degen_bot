"""Receipt sources: news RSS, CryptoPanic and Reddit, with faked HTTP."""

from datetime import UTC, datetime, timedelta
from email.utils import format_datetime

import httpx2 as httpx
import pytest

from agents.data.posts import CryptoPanic, NewsFeeds, PostFinder, Reddit, mentions, parse_feed

pytestmark = pytest.mark.anyio

NOW = datetime.now(UTC).replace(microsecond=0)


def rss(*items: tuple[str, str, datetime]) -> str:
    body = "".join(
        f"<item><title>{title}</title><link>{link}</link>"
        f"<pubDate>{format_datetime(when)}</pubDate></item>"
        for title, link, when in items
    )
    head = '<?xml version="1.0"?><rss version="2.0"><channel><title>Feed</title>'
    return f"{head}{body}</channel></rss>"


ATOM = f"""<?xml version="1.0" encoding="UTF-8"?>
<feed xmlns="http://www.w3.org/2005/Atom">
  <entry><title>Solana validators ship an upgrade</title>
    <link href="https://example.org/sol"/><updated>{NOW.isoformat()}</updated></entry>
  <entry><title>No link here</title><updated>{NOW.isoformat()}</updated></entry>
</feed>"""


def test_mentions_needs_the_ticker_or_a_name():
    assert mentions("ETH", "ETH breaks out")
    assert mentions("ETH", "Ethereum fees fall again")
    assert mentions("LINK", "Chainlink adds a new feed")
    assert not mentions("LINK", "Click this link to read more")
    assert not mentions("SOL", "A solid week for markets")
    assert not mentions("ADA", "Canada considers a reserve")
    assert mentions("HYPE", "HYPE doubles")  # an asset without a name list


def test_parse_rss_and_atom():
    posts = parse_feed(
        rss(("Bitcoin slips", "https://www.coindesk.com/a", NOW), ("", "https://x.org/b", NOW)),
        "https://www.coindesk.com/arc/outboundfeeds/rss/",
    )
    assert [(p.kind, p.title, p.url, p.source) for p in posts] == [
        ("news", "Bitcoin slips", "https://www.coindesk.com/a", "coindesk.com")
    ]
    assert posts[0].published_at == NOW

    atom = parse_feed(ATOM, "https://example.org/feed")
    assert [(p.title, p.url) for p in atom] == [
        ("Solana validators ship an upgrade", "https://example.org/sol")
    ]


async def test_news_picks_the_newest_fresh_headline_and_caches():
    calls = []
    feeds = {
        "https://a.example/rss": rss(
            ("Ethereum upgrade lands", "https://a.example/old", NOW - timedelta(hours=5)),
            ("Ether rallies", "https://a.example/new", NOW - timedelta(hours=1)),
            ("ETH from last week", "https://a.example/stale", NOW - timedelta(days=6)),
        ),
        "https://b.example/rss": "<html>not a feed",
    }

    def handler(request):
        calls.append(str(request.url))
        return httpx.Response(200, text=feeds[str(request.url)])

    async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as client:
        news = NewsFeeds(client, list(feeds))
        post = await news.for_asset("ETH")
        assert post.url == "https://a.example/new" and post.source == "a.example"
        assert await news.for_asset("DOGE") is None
        assert len(calls) == 2  # one fetch per feed, the second lookup used the cache


async def test_cryptopanic_is_skipped_without_a_token_and_parsed_with_one():
    def handler(request):
        assert (
            request.url.params["auth_token"] == "tok" and request.url.params["currencies"] == "BTC"
        )
        return httpx.Response(
            200,
            json={
                "results": [
                    {"title": "No link", "published_at": NOW.isoformat()},
                    {
                        "title": "Bitcoin ETF inflows return",
                        "published_at": NOW.isoformat().replace("+00:00", "Z"),
                        "original_url": "https://news.example/btc",
                        "source": {"title": "News Example"},
                    },
                ]
            },
        )

    async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as client:
        assert await CryptoPanic(client, "").for_asset("BTC") is None
        post = await CryptoPanic(client, "tok").for_asset("BTC")
        assert (post.title, post.url, post.source) == (
            "Bitcoin ETF inflows return", "https://news.example/btc", "News Example"
        )  # fmt: skip


async def test_reddit_gets_a_token_once_and_returns_a_matching_post():
    seen = []

    def handler(request):
        seen.append(request)
        if request.url.host == "www.reddit.com":
            assert request.headers["Authorization"].startswith("Basic ")
            return httpx.Response(200, json={"access_token": "abc", "expires_in": 3600})
        assert request.headers["Authorization"] == "Bearer abc"
        child = lambda **data: {"data": data}  # noqa: E731
        return httpx.Response(
            200,
            json={
                "data": {
                    "children": [
                        child(
                            title="Daily thread", permalink="/r/x/1", created_utc=NOW.timestamp()
                        ),
                        child(
                            title="Dogecoin NSFW",
                            permalink="/r/x/2",
                            over_18=True,
                            created_utc=NOW.timestamp(),
                        ),
                        child(
                            title="Is DOGE dead or resting?",
                            permalink="/r/dogecoin/3",
                            subreddit_name_prefixed="r/dogecoin",
                            created_utc=NOW.timestamp(),
                        ),
                    ]  # fmt: skip
                }
            },
        )

    async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as client:
        assert await Reddit(client, "", "").for_asset("DOGE") is None
        reddit = Reddit(client, "id", "secret")
        post = await reddit.for_asset("DOGE")
        assert (post.kind, post.source) == ("reddit", "r/dogecoin")
        assert post.url == "https://www.reddit.com/r/dogecoin/3"
        await reddit.for_asset("DOGE")
        assert [r.url.host for r in seen] == [
            "www.reddit.com",
            "oauth.reddit.com",
            "oauth.reddit.com",
        ]


async def test_finder_moves_on_when_a_source_fails():
    def handler(request):
        if "reddit" in request.url.host:
            return httpx.Response(403)
        return httpx.Response(200, text=rss(("XRP jumps", "https://a.example/xrp", NOW)))

    async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as client:
        finder = PostFinder(
            Reddit(client, "id", "secret"),
            CryptoPanic(client, ""),
            NewsFeeds(client, ["https://a.example/rss"]),
        )
        assert (await finder.find("XRP")).url == "https://a.example/xrp"
        assert await finder.find("BTC") is None
