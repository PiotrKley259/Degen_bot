"""Shared HTTP plumbing for the collectors."""

from typing import Any

import httpx2 as httpx

from agents.data.types import SourceError

USER_AGENT = "python:degenbot.hackathon:v0.1 (testnet trading bots)"


def new_client(timeout: float = 15.0) -> httpx.AsyncClient:
    return httpx.AsyncClient(
        timeout=httpx.Timeout(timeout, connect=10.0),
        headers={"User-Agent": USER_AGENT},
        follow_redirects=True,
    )


def _retry_after(response: httpx.Response) -> float | None:
    value = response.headers.get("Retry-After")
    try:
        return float(value) if value else None
    except ValueError:
        return None


async def request(
    client: httpx.AsyncClient, method: str, url: str, **kwargs: Any
) -> httpx.Response:
    """One request; network errors and bad statuses become SourceError.

    A 429 or 418 carries the pause the server asked for, so the caller can back off.
    """
    try:
        response = await client.request(method, url, **kwargs)
    except httpx.HTTPError as exc:
        raise SourceError(f"{method} {url}: {type(exc).__name__}") from exc
    if response.status_code in (418, 429):
        raise SourceError(
            f"{method} {url}: rate limited ({response.status_code})",
            retry_after=_retry_after(response) or 60.0,
        )
    if response.status_code >= 400:
        raise SourceError(f"{method} {url}: HTTP {response.status_code}")
    return response


async def get_json(client: httpx.AsyncClient, url: str, **kwargs: Any) -> Any:
    response = await request(client, "GET", url, **kwargs)
    try:
        return response.json()
    except ValueError as exc:
        raise SourceError(f"GET {url}: response is not JSON") from exc


async def post_json(client: httpx.AsyncClient, url: str, body: dict[str, Any]) -> Any:
    response = await request(client, "POST", url, json=body)
    try:
        return response.json()
    except ValueError as exc:
        raise SourceError(f"POST {url}: response is not JSON") from exc
