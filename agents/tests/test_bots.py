"""The five rule sets, without any LLM or network."""

import random

import pytest

from agents.bots import CAST, PERSONAS, persona_for
from agents.bots.base import BotView, Idea
from agents.bots.voice import (
    REACTIONS,
    STYLE,
    call_messages,
    character,
    clean,
    confident,
    one_sided,
    proposes,
    reaction_messages,
    scripted_line,
    scripted_reaction,
    turn,
)
from agents.engine import numbers_ok
from agents.repo import CallRow
from agents.tests.market_helpers import market, put

NOW = 1_800_000_000


def view(state, venue="binance", open_calls=(), memory=None, equity=1000.0, now=NOW):
    return BotView(
        label="bot",
        venue=venue,
        state=memory or {},
        market=state,
        assets=state.assets(venue, "perp"),
        open_calls=list(open_calls),
        bankroll=1000.0,
        equity=equity,
        now=now,
    )


def held(asset, bet=10.0):
    return CallRow(
        id="call_000001", bot="bot", created_at=NOW, status="open", venue="binance",
        market="perp", asset=asset, instrument=f"{asset}USDT", side="long", leverage=1,
        entry=1.0, target=2.0, stop=0.5, bet_usd=bet, sentence="", receipts={},
    )  # fmt: skip


def test_the_cast_is_complete_and_ordered():
    assert [p.key for p in CAST] == ["train", "knife", "ath", "moon", "martingale"]
    assert [p.label for p in CAST] == ["chad", "kevin", "tina", "moonmommy", "dave"]
    assert set(PERSONAS) == {"train", "knife", "ath", "moon", "martingale", "waterfall"}
    assert {p.venue for p in CAST} == {"derive", "binance"}


def test_chad_buys_the_biggest_liquid_gainer():
    state = market(NOW, {"BTC": (50000, 1.0, 60000), "ETH": (2000, 5.0, 2500), "SOL": (20, 4, 30)})
    idea = persona_for("train").look(view(state, "derive"))
    assert (idea.asset, idea.side, idea.leverage, idea.bet_usd) == ("ETH", "long", 3, 25.0)
    assert idea.research[0] == "ETH is up 5.0% in 24h, the biggest gainer of 3 watched assets."
    assert idea.research[1] == "24h volume is 2.0x its 7-day average."
    assert 2 <= len(idea.research) <= 3

    # He does not buy what he already holds, and takes the next one.
    assert persona_for("train").look(view(state, "derive", [held("ETH")])).asset == "SOL"

    # An illiquid pump does not count.
    put(state, NOW, "DOGE", 0.1, change=40.0, volume=1e6)
    assert persona_for("train").look(view(state, "derive")).asset == "ETH"


def test_chad_waits_when_nothing_pumps():
    state = market(NOW, {"BTC": (50000, 1.0, 60000), "ETH": (2000, 2.9, 2500)})
    assert persona_for("train").look(view(state)) is None
    assert persona_for("train", {"min_gain_pct": 2.5}).look(view(state)).asset == "ETH"


def test_kevin_buys_the_deepest_drop_from_the_recent_high():
    state = market(NOW, {"BTC": (50000, -1, 60000), "ETH": (1500, -6, 2500), "SOL": (21, -2, 30)})
    idea = persona_for("knife").look(view(state))
    assert (idea.asset, idea.side) == ("ETH", "long")
    assert idea.research[0].startswith("ETH is 40.0% below its 30-day high")
    assert idea.research[1] == "ETH is down 6.0% in 24h."
    # 16.7% and 30% below are not far enough for the default Kevin without ETH.
    quiet = market(NOW, {"BTC": (50000, -1, 60000), "SOL": (25, -2, 30)})
    assert persona_for("knife").look(view(quiet)) is None


def test_tina_shorts_a_new_high_with_small_size():
    state = market(NOW, {"BTC": (61000, 3, 60000), "ETH": (2000, 1, 2500)})
    idea = persona_for("ath").look(view(state, "derive"))
    assert (idea.asset, idea.side, idea.bet_usd) == ("BTC", "short", 10.0)
    assert idea.research[0] == "BTC just set a new 30-day high."
    assert idea.bet_usd < persona_for("train").look(view(state, "derive")).bet_usd

    near = market(NOW, {"BTC": (59900, 3, 60000)})
    assert persona_for("ath").look(view(near)).research[0].startswith("BTC is within 0.2%")
    far = market(NOW, {"BTC": (59000, 3, 60000)})
    assert persona_for("ath").look(view(far)) is None


def test_moon_mommy_buys_on_a_schedule_and_alternates():
    state = market(NOW, {"BTC": (50000, -8, 60000), "ETH": (2000, -9, 2500)})
    moon = persona_for("moon")
    first = moon.look(view(state))
    assert (first.asset, first.side, first.leverage, first.market) == ("BTC", "long", 1, "spot")
    assert first.bet_usd == 40.0
    assert first.state_update == {"last_buy_at": NOW, "buys": 1}

    assert moon.look(view(state, memory=first.state_update, now=NOW + 11 * 3600)) is None
    second = moon.look(view(state, memory=first.state_update, now=NOW + 12 * 3600))
    assert second.asset == "ETH" and second.research[0].startswith("Buy number 2")
    # Derive lists perpetuals only.
    assert moon.look(view(state, "derive")).market == "perp"
    # She has no exit of her own: levels far away, never closed for age.
    assert moon.p["max_hold_hours"] == 0 and moon.p["stop_pct"] >= 50


def test_dave_doubles_after_each_loss_until_all_in():
    state = market(NOW, {"BTC": (50000, 1, 60000), "ETH": (2000, -7, 2500)})
    dave = persona_for("martingale")
    bets = []
    memory: dict = {}
    for _ in range(4):
        idea = dave.look(view(state, memory=memory))
        assert idea.asset == "ETH"  # the biggest mover in either direction
        bets.append(idea.bet_usd)
        dave.after_close(memory, won=False)
    assert bets == [10.0, 20.0, 40.0, 80.0]
    assert memory == {"losses_in_a_row": 4}
    assert "4 losses in a row" in dave.look(view(state, memory=memory)).research[0]

    # He cannot cover the next double: everything he has left goes in.
    assert dave.look(view(state, memory={"losses_in_a_row": 9}, equity=137.5)).bet_usd == 137.5
    assert dave.look(view(state, memory={"losses_in_a_row": 9}, equity=0.4)) is None

    dave.after_close(memory, won=True)
    assert memory == {"losses_in_a_row": 0}
    assert dave.look(view(state, memory=memory)).bet_usd == 10.0
    assert dave.look(view(state, open_calls=[held("ETH")])) is None  # one bet at a time


def test_nobody_bets_more_than_they_have_left():
    state = market(NOW, {"ETH": (2000, 5.0, 2500)})
    assert persona_for("train").look(view(state, equity=12.0)).bet_usd == 12.0
    assert persona_for("train").look(view(state, equity=0.5)) is None
    tied_up = [held("BTC", bet=990.0)]
    assert persona_for("train").look(view(state, open_calls=tied_up)).bet_usd == 10.0


@pytest.mark.parametrize("key", sorted(PERSONAS))
def test_a_child_has_slightly_different_parameters_within_bounds(key):
    parent = persona_for(key)
    rng = random.Random(7)
    for _ in range(50):
        child = parent.mutated(rng)
        assert child.keys() == parent.p.keys()
        for name, (low, high) in parent.tunable.items():
            assert low <= child[name] <= high
            assert 0.79 * parent.p[name] <= child[name] <= 1.26 * parent.p[name] or child[name] in (
                low,
                high,
            )
        assert {k: v for k, v in child.items() if k not in parent.tunable} == {
            k: v for k, v in parent.p.items() if k not in parent.tunable
        }
    assert parent.mutated(random.Random(1)) != parent.p


@pytest.mark.parametrize("key", sorted(PERSONAS))
def test_scripted_lines_follow_the_voice_rules(key):
    persona = persona_for(key)
    state = market(NOW, {"BTC": (60500, 5, 60000), "ETH": (1500, -7, 2500)})
    idea = persona.look(view(state))
    calls = persona.scripted_calls(idea, 1234.5)
    lines = [*persona.scripted_lines(), *calls]
    assert len(persona.scripted_lines()) >= 6 and len(calls) >= 4
    assert len(set(lines)) == len(lines)
    for line in lines:
        assert clean(line) == line and len(line) <= 220
        assert confident(line) and proposes(line)
    for line in calls:
        # Every wording names the asset, the price and the side, and only numbers of the idea.
        assert idea.asset in line and "1234.5" in line and one_sided(line, idea.side)
        assert numbers_ok(line, f"1234.5 {idea.leverage:g} {idea.bet_usd:g}")
    # A bot moves through its wordings one by one and starts again after the last.
    said = [persona.scripted_call(idea, 1234.5, turn) for turn in range(len(calls) + 1)]
    assert said[:-1] == calls and said[-1] == calls[0]
    assert [scripted_line(persona, "hello", turn) for turn in range(6)] == (
        persona.scripted_lines()[:6]
    )
    assert scripted_line(persona, "hello") == scripted_line(persona, "hello")
    assert scripted_line(persona, "hello") in persona.scripted_lines()


def test_a_bot_stands_behind_its_trade():
    # Lines seen on the live floor on 2026-12-04, which the user asked to get rid of.
    for doubting in (
        "I'm so sorry, I think I just made a terrible trade, I bought BTC at 48379.1.",
        "I just bought a falling knife... again. Guess this time really is the bottom, sorry...",
        "I already regret this one, but here we go.",
        "My apologies in advance to anyone copying me.",
    ):
        assert not confident(doubting)
    for sure in (
        "BTC at 48379.1 is a gift and I'm taking it. The bottom is in, I checked twice.",
        "I usually buy the top, bro, and I'm doing it again with a smile.",
        "No regrets is a lifestyle. Long ETH.",
    ):
        assert confident(sure)
    assert "never apologise" in STYLE and "conviction" in STYLE
    assert "apologises" not in persona_for("knife").voice


def test_a_call_is_a_proposal_not_a_report():
    # The user on 2026-12-04: "the bots cannot say that they bought something, they are
    # proposing you to buy it".
    for report in (
        "I just bought BTC at 48379.1 with 2x leverage, the deal of the century.",
        "Bro, I went long ETH at 1548.6 and I'm not looking back.",
        "I've shorted SOL at 88.2 because the euphoria has to end.",
        "I'm so sure about this that I already bought it.",
        "Just bought the dip, sweetie.",
        "I made another savvy trade, dear.",
        "I'm shorting SOL with 2x leverage at 88.2, and the euphoria can thank me later.",
        "I'm puttin' my 25 bucks on this one, bro.",
        "I'll short SOL at 88.2 because it is due.",
        "I'm gonna buy XRP at 0.7834 with 5x leverage.",
    ):
        assert not proposes(report), report
    for proposal in (
        "Buy BTC at 48379.1 with 2x leverage. This is the bottom and I called it.",
        "Go long ETH at 1548.6, bro. I usually call the top, so plan accordingly.",
        "Short SOL at 88.2, small. Everyone is thrilled, which is my cue.",
        "I would buy this knife by the handle. You should too.",
        "This is your trade to take, and what a trade.",
    ):
        assert proposes(proposal), proposal
    assert "never say that you bought" in STYLE and "do not give advice" not in STYLE
    assert one_sided("Buy BTC at 48379.1, this is the bottom.", "long")
    assert not one_sided("Buy SOL at 88.2. Short SOL at 88.2.", "short")
    assert not one_sided("Buy ETH, bro, and short the bears.", "long")
    assert one_sided("Short SOL at 88.2, small. Everyone is thrilled.", "short")


def test_clean_rejects_what_the_voice_rules_forbid():
    assert clean('  "Long ETH, bro.\n Probably the top."  ') == "Long ETH, bro. Probably the top."
    assert clean(None) is None and clean("") is None and clean("ok") is None
    for bad in (
        "This is guaranteed to print, bro.",
        "Risk-free money, you can't lose on this one.",
        "It's a sure thing, trust me on this trade.",
        "Buy ETH with 3x leverage, can't go wrong, green candles everywhere!",
        "This is the bottom and I'm never wrong. Buy BTC.",
        "This bet of 10 bucks will change your life, trust me.",
    ):
        assert clean(bad) is None
    long = "I bought the top again. " * 30
    assert len(clean(long)) <= 280 and clean(long).endswith(".")


def test_an_owners_character_is_tidied_and_held_to_the_house_rules():
    assert character('  Speaks  only in "haiku".\n Loves soup. ') == (
        "Speaks only in 'haiku'. Loves soup."
    )
    for bad in ("x", "Promises guaranteed profit, always.", "Talks about porn all day."):
        with pytest.raises(ValueError):
            character(bad)
    persona = persona_for("knife", {"voice": "Speaks only in haiku."})
    assert persona.voice.endswith('describes your character like this: "Speaks only in haiku.".')
    assert "Buys whatever has fallen furthest below its 30-day high." in persona.voice
    assert "Knife Catcher Kevin" in persona_for("knife").voice  # the house voice is unchanged
    assert all(cls.summary.endswith(".") for cls in PERSONAS.values())


def test_fixed_reactions_differ_between_bots_and_between_turns():
    for stance, wordings in REACTIONS.items():
        assert len(wordings) >= 5 and len(set(wordings)) == len(wordings)
        for text in wordings:
            line = text.format(sender="Top Signal Tina")
            assert clean(line) == line and confident(line) and proposes(line)
        # One bot, five reactions in a row: five different lines.
        mine = [scripted_reaction(stance, "Tina", turn("kevin", n)) for n in range(5)]
        assert len(set(mine)) == 5
        # Three bots answering the same call never share a line, wherever each one starts.
        thread: list[str] = []
        for label in ("chad", "dave", "kevin"):
            thread.append(scripted_reaction(stance, "Tina", turn(label, 0), set(thread)))
        assert len(set(thread)) == 3
    assert turn("chad", 0) != turn("dave", 0) and turn("chad", 1) == turn("chad", 0) + 1


def test_a_pitch_prompt_changes_its_angle_and_bans_earlier_openings():
    persona = persona_for("train")
    idea = Idea("ETH", "long", 3, 4.0, 2.0, 25, ["ETH is up 5.1% in 24 hours."])
    systems = [call_messages(persona, idea, 2000, n)[0]["content"] for n in range(7)]
    assert len(set(systems[:6])) == 6 and systems[6] == systems[0]
    assert all("Pitch your new trade idea" in text and "open differently" not in text
               for text in systems)  # fmt: skip
    earlier = ["Bro, listen up! Buy ETH at 1990.", "Bro, listen up, ETH again.", "Yo, bro! Long."]
    system, user = (m["content"] for m in call_messages(persona, idea, 2000, 0, earlier))
    assert 'already opened with "Bro, listen up" or "Yo, bro! Long"' in system
    assert "1990" not in system + user  # an old price cannot leak into the new pitch


def test_a_reaction_prompt_asks_for_the_bots_own_words():
    persona = persona_for("ath")
    systems = [
        reaction_messages(persona, "copy", "Buy SOL at 60.535.", "Maboy", "no record", n)[0][
            "content"
        ]
        for n in range(5)
    ]
    assert all("do not repeat phrases from the pitch" in text for text in systems)
    assert len(set(systems[:4])) == 4 and systems[4] == systems[0]


def test_waterfall_shorts_the_biggest_liquid_loser():
    state = market(NOW, {"BTC": (50000, -1, 60000), "ETH": (2000, -5, 2500), "SOL": (20, -4, 30)})
    idea = persona_for("waterfall").look(view(state, "derive"))
    assert (idea.asset, idea.side, idea.leverage, idea.bet_usd) == ("ETH", "short", 3, 25.0)
    assert persona_for("waterfall").look(view(state, "derive", [held("ETH")])).asset == "SOL"
    put(state, NOW, "DOGE", 0.1, change=-40.0, volume=1e6)
    assert persona_for("waterfall").look(view(state, "derive")).asset == "ETH"
    quiet = market(NOW, {"BTC": (50000, -2.9, 60000)})
    assert persona_for("waterfall").look(view(quiet)) is None
