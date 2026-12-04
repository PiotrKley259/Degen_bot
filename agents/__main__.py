"""Run the backend: `python -m agents` from the repo root."""

import logging

import uvicorn

from agents.config import get_settings


def main() -> None:
    settings = get_settings()
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s %(message)s")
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
