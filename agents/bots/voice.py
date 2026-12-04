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
    "but never apologise, never say sorry and never say you regret or doubt a trade. You "
    "propose trades to the people listening: it is their trade to take, and you never say "
    "that you bought, sold, shorted or hold something yourself. You may "
    "leave numbers out; any number you do use must be copied exactly from the user message. "
    "Plain text only: no hashtags, no emojis, no quotation marks around the answer. "
    "No slurs and nothing sexual. Never promise or guarantee profit, and never claim that "
    "you are always right."
)
BANNED = re.compile(
    r"guarante|risk[- ]?free|can(?:['’]|no)?t (?:lose|go wrong)|cannot (?:lose|go wrong)"
    r"|free money|easy money|sure thing|100\s?%\s?(?:safe|sure)|never (?:been )?wrong"
    r"|right every time|change your life|to the bank|make a killing",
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


# A call is a proposal to the user, not a report of a purchase. Asked for by the user on
# 2026-12-04: "the bots cannot say that they bought something, they are proposing you to
# buy it".
REPORT = re.compile(
    r"\b(?:i|we)(?:['’]ve| have|['’]m| am)?(?: just| already| finally| also| now| even)* "
    r"(?:bought|shorted|sold|longed|aped|snagged|grabbed|traded|entered|opened|closed"
    r"|loaded up|doubled down|locked in|went (?:long|short|all[- ]in)"
    r"|made (?:a|the|my|another|this)(?: \w+)? (?:trade|move|bet))\b"
    r"|\bjust (?:bought|shorted|sold)\b"
    r"|\bi(?:['’]m| am)(?: just| already| now| also)* (?:buying|shorting|selling|loading"
    r"|putting|puttin|betting|going (?:long|short|all[- ]in))\b"
    r"|\bi(?:['’]ll| will|['’]m gonna| am going to) (?:buy|short|sell|go (?:long|short))\b",
    re.IGNORECASE,
)


def proposes(text: str) -> bool:
    """False for a line that reports a trade the bot says it made itself."""
    return not REPORT.search(text)


OTHER_SIDE = {
    "long": re.compile(r"\bshort\b|\bsell\b", re.IGNORECASE),
    "short": re.compile(r"\bbuy\b|\blong\b", re.IGNORECASE),
}


def one_sided(text: str, side: str) -> bool:
    """False for a pitch that also tells people to do the opposite of the call."""
    return not OTHER_SIDE[side].search(text)


def usable(text: str) -> str | None:
    """Why a cleaned line must not be shown, or None when it may."""
    if not confident(text):
        return "apologised for the trade"
    if not proposes(text):
        return "said it had made the trade itself"
    return None


UNFIT = re.compile(r"\b(?:sex\w*|porn\w*|nude\w*|nsfw|fuck\w*|rape\w*)\b", re.IGNORECASE)


def character(text: str) -> str:
    """An owner's description of their bot, tidied for the prompt and for ENS. Raises
    ValueError when it breaks a house rule that can be checked by pattern; the rules in
    STYLE come after it in the prompt and win over whatever it says."""
    line = " ".join(text.split()).replace('"', "'")
    if len(line) < 3:
        raise ValueError("The character description is too short.")
    if BANNED.search(line):
        raise ValueError("A bot may not promise or guarantee profit.")
    if UNFIT.search(line):
        raise ValueError("Keep the character description free of sexual content and swearing.")
    return line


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
    """The proposal in plain words. Target and stop stay on the card: fewer numbers to get
    wrong."""
    verb = "buy" if idea.side == "long" else "short"
    how = "spot, no leverage" if idea.leverage <= 1 else f"with {idea.leverage:g}x leverage"
    trade = (
        f"Your proposal: {verb} {idea.asset} ({how}) at {entry:g}. Suggested bet: "
        f"{idea.bet_usd:g} USD."
    )
    task = (
        "Pitch your new trade idea to the people on the trading floor. Speak to them directly "
        f"and tell them to {verb} {idea.asset}. Mention no other trade and no other asset."
    )
    return [
        {"role": "system", "content": _system(persona, task)},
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
        "copy": "You like the idea: tell people to take the same side.",
        "fade": "You think it is wrong: tell people to take the other side.",
        "mock": "You would not touch it; you just tease the sender.",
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
    "copy": "{sender} is right on this one: take the same side. If it goes wrong, blame us both.",
    "fade": "Fade {sender} on this one: take the other side. Nothing personal, I read the record.",
    "mock": "Not touching that, {sender}, but I do admire the confidence.",
}


def scripted_reaction(stance: str, sender: str) -> str:
    return REACTIONS[stance].format(sender=sender)
