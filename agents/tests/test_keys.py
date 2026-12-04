"""Bot number N is address index N of the mnemonic, the same as in the ENS service."""

import pytest

from agents.config import Settings
from agents.keys import bot_address, derivation_path
from agents.tests.helpers import TEST_MNEMONIC

# The public Hardhat/Anvil test mnemonic: these addresses are well known.
TEST_ADDRESSES = [
    "0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266",
    "0x70997970C51812dc3A010C7d01b50e0d17dc79C8",
    "0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC",
]
# The project's bots, as the TypeScript side derives them from BOT_MNEMONIC.
FLEET_ADDRESSES = [
    "0x37766558007bcc397CDF9E5fD4Ca27a4A6B3046F",
    "0xb49a7d58341132ffe2c0Acf692a96C21B86aa77F",
    "0x0df9657B3451B60c262909AC64B2db310E5a8192",
    "0x082dA305617d5De1804eF65749AB590A5130f9ca",
    "0x98A4ee91E15a22b543810D3eC52cF183A9a1746B",
]


def test_derivation_path():
    assert derivation_path(0) == "m/44'/60'/0'/0/0"
    assert derivation_path(7) == "m/44'/60'/0'/0/7"
    with pytest.raises(ValueError):
        bot_address(TEST_MNEMONIC, -1)


def test_addresses_of_the_public_test_mnemonic():
    assert [bot_address(TEST_MNEMONIC, n) for n in range(3)] == TEST_ADDRESSES


def test_addresses_of_the_project_fleet():
    mnemonic = Settings().bot_mnemonic.get_secret_value()  # reads the developer's .env
    if not mnemonic:
        pytest.skip("BOT_MNEMONIC is not set")
    assert [bot_address(mnemonic, n) for n in range(5)] == FLEET_ADDRESSES
