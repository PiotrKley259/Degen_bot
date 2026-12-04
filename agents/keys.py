"""Bot keys: bot number N is address index N of BOT_MNEMONIC (CLAUDE.md).

The ENS service derives the same keys in TypeScript; tests pin the addresses
on both sides.
"""

from eth_account import Account
from eth_account.signers.local import LocalAccount

Account.enable_unaudited_hdwallet_features()


def derivation_path(index: int) -> str:
    return f"m/44'/60'/0'/0/{index}"


def bot_account(mnemonic: str, index: int) -> LocalAccount:
    if index < 0:
        raise ValueError("The bot index cannot be negative.")
    return Account.from_mnemonic(mnemonic, account_path=derivation_path(index))


def bot_address(mnemonic: str, index: int) -> str:
    return bot_account(mnemonic, index).address
