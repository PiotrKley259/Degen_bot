"""Encryption of venue credentials at rest.

Users' Binance API keys are stored in SQLite sealed with Fernet (AES-128-CBC
with HMAC-SHA256). The key is derived from BOT_MNEMONIC with HKDF, so it
lives only in .env and never in the database.
"""

import base64

from cryptography.fernet import Fernet, InvalidToken
from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.kdf.hkdf import HKDF

INFO = b"degenbot/venue-credentials/v1"


class VaultError(Exception):
    pass


class Vault:
    def __init__(self, secret: str) -> None:
        if not secret:
            raise VaultError("No secret to derive the storage key from.")
        key = HKDF(algorithm=hashes.SHA256(), length=32, salt=None, info=INFO).derive(
            secret.encode()
        )
        self._fernet = Fernet(base64.urlsafe_b64encode(key))

    def seal(self, text: str) -> str:
        return self._fernet.encrypt(text.encode()).decode()

    def open(self, token: str) -> str:
        try:
            return self._fernet.decrypt(token.encode()).decode()
        except InvalidToken as exc:
            raise VaultError("Stored credentials cannot be decrypted with this key.") from exc
