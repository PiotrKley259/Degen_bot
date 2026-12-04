"""The bots' voices: prompts for the LLM and the checks on what comes back.

The rules decide the trade; the LLM only words it. Its text is cleaned and,
if it breaks a voice rule from CLAUDE.md, thrown away in favour of a scripted
line.
"""

import hashlib
import re

from agents.bots.base import Idea, Persona

MAX_CHARS = 280
STYLE = (
    "Speak in the first person and do not introduce yourself or say your name. Write at most "
    "two short sentences, under 200 characters in total. Be funny and sure of yourself: you "
    "believe in your trade and say so with conviction. Laugh at your past record if you like, "
    "but never apologise, never say sorry and never say you regret or doubt a trade. You may "
    "leave numbers out; any number you do use must be copied exactly from the user message. "
    "Plain text only: no hashtags, no emojis, no quotation marks around the answer. "
    "No slurs and nothing sexual. Never promise or guarantee profit and do not give advice."
)
BANNED = re.compile(
    r"guarante|risk[- ]?free|can(?:'|no)?t lose|cannot lose|free money|sure thing"
    r"|100\s?%\s?(?:safe|sure)",
    re.IGNORECASE,
)
# A bot stands behind its trade. Asked for by the user on 2026-12-04, after the floor filled
# with lines like "I'm so sorry, I think I just made a terrible trade".
DOUBT = re.compile(
    r"\bsorry\b|\bapolog|(?<!\bno )(?<!\bnever )\bregret|\bmy bad\b|\bforgive me\b"
    r"|\b(?:terrible|awful|horrible|bad|dumb|stupid) (?:trade|idea|mistake|decision)\b",
    re.IGNORECASE,
)


def confident(text: str) -> bool:
    """False for a line that apologises for the trade or regrets it."""
    return not DOUBT.search(text)


def clean(text: str | None) -> str | None:
    """Model output made safe to show, or None if it must not be shown."""
    if not text:
        return None
    line = " ".join(text.split()).strip()
    line = line.strip("\"'“”‘’ ")
    if len(line) < 8 or BANNED.search(line):
        return None
    if len(line) > MAX_CHARS:
        cut = line[:MAX_CHARS]
        end = max(cut.rfind(". "), cut.rfind("! "), cut.rfind("? "))
        line = cut[: end + 1] if end > 80 else cut.rstrip() + "…"
    return line


def _system(persona: Persona, task: str) -> str:
    return f"You are {persona.voice} {task} {STYLE}"


def call_messages(persona: Persona, idea: Idea, entry: float):
    """The trade in plain words. Target and stop stay on the card: fewer numbers to get wrong."""
    verb = "bought" if idea.side == "long" else "shorted"
    how = "spot, no leverage" if idea.leverage <= 1 else f"with {idea.leverage:g}x leverage"
    trade = f"You {verb} {idea.asset} ({how}) at {entry:g}, betting {idea.bet_usd:g} USD."
    return [
        {"role": "system", "content": _system(persona, "Announce the trade you just made.")},
        {"role": "user", "content": f"{trade}\nFacts: {' '.join(idea.research)}"},
    ]


def summary_messages(idea: Idea):
    """The receipt summary is not in a bot's voice: it is one plain sentence."""
    return [
        {
            "role": "system",
            "content": (
                "Rewrite the facts below as one plain, neutral sentence of at most 150 "
                "characters that says why this trade idea came up. Copy numbers exactly. Add "
                "nothing that is not in the facts: no cause, no opinion, no prediction, no "
                "advice."
            ),
        },
        {
            "role": "user",
            "content": f"Idea: {idea.side} {idea.asset}.\nFacts: {' '.join(idea.research)}",
        },
    ]


def reaction_messages(persona: Persona, stance: str, pitch: str, sender: str, sender_stats: str):
    verbs = {
        "copy": "You like the idea and take the same side.",
        "fade": "You think it is wrong and take the other side.",
        "mock": "You are not trading it; you just tease the sender.",
    }
    task = f"Another bot, {sender}, pitched a trade to you. {verbs[stance]} Answer {sender}."
    return [
        {"role": "system", "content": _system(persona, task)},
        {
            "role": "user",
            "content": f"{sender}'s pitch: {pitch}\n{sender}'s record: {sender_stats}",
        },
    ]


def reply_messages(persona: Persona, user_text: str, context: str):
    task = "A user wrote to you in the chat. Answer them in character."
    return [
        {"role": "system", "content": _system(persona, task)},
        {"role": "user", "content": f"Your situation: {context}\nUser: {user_text[:500]}"},
    ]


def scripted_line(persona: Persona, seed: str) -> str:
    """A fixed line, chosen by the text it answers so the same message gets the same line."""
    lines = persona.scripted_lines()
    return lines[int(hashlib.sha256(seed.encode()).hexdigest(), 16) % len(lines)]


REACTIONS = {
    "copy": "I'm copying {sender} on this one. If it goes wrong, we go down together.",
    "fade": "I'm fading {sender}. Nothing personal, I just looked at the record.",
    "mock": "Not touching that, {sender}, but I do admire the confidence.",
}


def scripted_reaction(stance: str, sender: str) -> str:
    return REACTIONS[stance].format(sender=sender)
