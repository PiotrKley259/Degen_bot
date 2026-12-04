"""Test helpers: schema validation against shared/ and request signing."""

import json
import time
from pathlib import Path
from typing import Any

from eth_account import Account
from jsonschema import Draft202012Validator, FormatChecker
from referencing import Registry, Resource

from agents.api.auth import cents, signable
from agents.config import REPO_ROOT

SHARED = REPO_ROOT / "shared"
# The public Hardhat and Anvil test phrase, the same one as in signing.vector.json.
TEST_MNEMONIC = "test test test test test test test test test test test junk"

Account.enable_unaudited_hdwallet_features()


class Schemas:
    """The JSON Schemas of one folder under shared/, with their relative $refs resolved."""

    def __init__(self, folder: Path) -> None:
        self.folder = folder
        self.files = sorted(folder.glob("*.schema.json"))
        self._registry = Registry().with_resources(
            (path.as_uri(), Resource.from_contents(json.loads(path.read_text())))
            for path in self.files
        )

    def names(self) -> list[str]:
        return [path.name.removesuffix(".schema.json") for path in self.files]

    def schema(self, name: str) -> dict[str, Any]:
        return json.loads((self.folder / f"{name}.schema.json").read_text())

    def example(self, name: str) -> Any:
        return json.loads((self.folder / f"{name}.example.json").read_text())

    def errors(self, name: str, payload: Any) -> list[str]:
        uri = (self.folder / f"{name}.schema.json").as_uri()
        validator = Draft202012Validator(
            {"$ref": uri}, registry=self._registry, format_checker=FormatChecker()
        )
        return [
            f"{'/'.join(str(p) for p in error.absolute_path)}: {error.message}"
            for error in validator.iter_errors(payload)
        ]

    def check(self, name: str, payload: Any) -> None:
        problems = self.errors(name, payload)
        assert not problems, f"{name}: {problems[:5]}"


API = Schemas(SHARED / "api")
ENS = Schemas(SHARED / "ens")


class Signer:
    """A test wallet that signs request bodies the way the web app will."""

    def __init__(self, index: int = 0) -> None:
        self._account = Account.from_mnemonic(TEST_MNEMONIC, account_path=f"m/44'/60'/0'/0/{index}")
        self.address: str = self._account.address

    def auth(self, primary_type: str, message: dict[str, Any], issued_at: int | None = None):
        issued = int(time.time()) if issued_at is None else issued_at
        signed = self._account.sign_message(signable(primary_type, {**message, "issuedAt": issued}))
        return {"issued_at": issued, "signature": "0x" + signed.signature.hex().removeprefix("0x")}

    def den(self, to: str, text: str, issued_at: int | None = None) -> dict[str, Any]:
        auth = self.auth("DenPost", {"to": to, "text": text}, issued_at)
        return {"user": self.address, "auth": auth, "to": to, "text": text}

    def action(
        self, call_id: str, action: str, amount_usd: float | None = None, issued_at=None
    ) -> dict[str, Any]:
        message = {
            "callId": call_id,
            "action": action,
            "amountCents": 0 if amount_usd is None else cents(amount_usd),
        }
        auth = self.auth("CallAction", message, issued_at)
        body: dict[str, Any] = {"user": self.address, "auth": auth}
        if amount_usd is not None:
            body["amount_usd"] = amount_usd
        return body

    def adopt(
        self,
        label: str,
        persona: str = "moon",
        venue: str = "derive",
        bankroll_usd: float = 250,
        max_bet_usd: float = 25,
        mode: str = "ask_first",
        **own: Any,  # display_name, voice, assets: signed as AdoptCustom
    ) -> dict[str, Any]:
        message = {
            "label": label,
            "persona": persona,
            "venue": venue,
            "bankrollCents": cents(bankroll_usd),
            "maxBetCents": cents(max_bet_usd),
            "mode": mode,
        }
        primary_type = "Adopt"
        if own:
            primary_type = "AdoptCustom"
            message |= {
                "displayName": own.get("display_name") or "",
                "voice": own.get("voice") or "",
                "assets": ",".join(own.get("assets") or []),
            }
        return {
            "user": self.address,
            "auth": self.auth(primary_type, message),
            "label": label,
            "persona": persona,
            "venue": venue,
            "limits": {"bankroll_usd": bankroll_usd, "max_bet_usd": max_bet_usd, "mode": mode},
            **own,
        }

    def retire(self, label: str, issued_at: int | None = None) -> dict[str, Any]:
        return {"user": self.address, "auth": self.auth("Retire", {"label": label}, issued_at)}

    def link_derive(
        self, bot: str, wallet: str, subaccount_id: int, issued_at=None
    ) -> dict[str, Any]:
        message = {"bot": bot, "wallet": wallet, "subaccountId": subaccount_id}
        return {
            "user": self.address,
            "auth": self.auth("LinkDerive", message, issued_at),
            "bot": bot,
            "wallet": wallet,
            "subaccount_id": subaccount_id,
        }

    def link_binance(self, bot: str, api_key: str, api_secret: str) -> dict[str, Any]:
        return {
            "user": self.address,
            "auth": self.auth("LinkBinance", {"bot": bot, "apiKey": api_key}),
            "bot": bot,
            "api_key": api_key,
            "api_secret": api_secret,
        }
