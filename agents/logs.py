"""Logging setup. Secrets stay out of the logs."""

import logging

# These libraries log every request URL at INFO. Some URLs carry credentials
# (a CryptoPanic token, a Binance request signature), so they only warn.
QUIET = ("httpx2", "httpx", "httpcore", "aiohttp", "web3", "urllib3", "huggingface_hub")


def configure_logging(level: int = logging.INFO) -> None:
    logging.basicConfig(level=level, format="%(asctime)s %(levelname)s %(name)s %(message)s")
    for name in QUIET:
        logging.getLogger(name).setLevel(logging.WARNING)
