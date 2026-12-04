"""Run the backend: `python -m agents` from the repo root."""

import logging

import uvicorn

from agents.config import get_settings
from agents.logs import configure_logging


def main() -> None:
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


if __name__ == "__main__":
    main()
