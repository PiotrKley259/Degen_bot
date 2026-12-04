"""Run the backend: `python -m agents` from the repo root.

`python -m agents retire <label>` asks the running backend to send one bot to the
graveyard. It is run on the machine the backend runs on.
"""

import json
import logging
import sys
import urllib.error
import urllib.request

import uvicorn

from agents.config import get_settings
from agents.logs import configure_logging


def serve() -> None:
    settings = get_settings()
    configure_logging()
    logging.getLogger("agents").info(
        "Starting on %s:%s in %s mode",
        settings.api_host,
        settings.api_port,
        "MOCK" if settings.mock else "live",
    )
    uvicorn.run(
        "agents.app:create_app", factory=True, host=settings.api_host, port=settings.api_port
    )


def retire(label: str) -> int:
    """Call the operator endpoint of the backend on this machine. ENS takes a while."""
    settings = get_settings()
    host = "127.0.0.1" if settings.api_host in ("0.0.0.0", "::") else settings.api_host
    headers = {"content-type": "application/json"}
    token = settings.admin_token.get_secret_value()
    if token:
        headers["authorization"] = f"Bearer {token}"
    request = urllib.request.Request(
        f"http://{host}:{settings.api_port}/admin/bots/{label}/retire",
        data=b"{}", headers=headers, method="POST",
    )  # fmt: skip
    try:
        with urllib.request.urlopen(request, timeout=600) as response:
            done = json.load(response)
    except urllib.error.HTTPError as exc:
        print(f"Not retired ({exc.code}): {exc.read().decode(errors='replace')}")
        return 1
    except OSError as exc:
        print(f"The backend on {host}:{settings.api_port} did not answer: {exc}")
        return 1
    print(f"{label} is retired: {done['name']}")
    print(f"Epitaph: {done['epitaph']}")
    if done["orders_closed"] or done["orders_failed"]:
        print(
            f"Real orders closed: {done['orders_closed']}, left open on the venue: "
            f"{done['orders_failed']}"
        )
    return 0


def main() -> None:
    args = sys.argv[1:]
    if not args:
        serve()
    elif len(args) == 2 and args[0] == "retire":
        sys.exit(retire(args[1]))
    else:
        print("Usage: python -m agents                  run the backend")
        print("       python -m agents retire <label>   send one bot to the graveyard")
        sys.exit(2)


if __name__ == "__main__":
    main()
