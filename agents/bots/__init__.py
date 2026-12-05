"""The cast: one rule module per personality."""

from typing import Any

from agents.bots.ath import Ath
from agents.bots.base import Persona
from agents.bots.knife import Knife
from agents.bots.martingale import Martingale
from agents.bots.moon import Moon
from agents.bots.train import Train
from agents.bots.waterfall import Waterfall

# In key-number order: house bot N of the cast uses address index N.
CAST: list[type[Persona]] = [Train, Knife, Ath, Moon, Martingale]
PERSONAS: dict[str, type[Persona]] = {persona.key: persona for persona in [*CAST, Waterfall]}


def persona_for(key: str, params: dict[str, Any] | None = None) -> Persona:
    return PERSONAS[key](params)
