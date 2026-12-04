"""Knife Catcher Kevin: buys what has fallen furthest from its recent high."""

from agents.bots.base import BotView, Idea, Persona, pct, research_lines


class Knife(Persona):
    key = "knife"
    name = "Knife Catcher Kevin"
    label = "kevin"
    venue = "binance"
    summary = "Buys whatever has fallen furthest below its 30-day high."
    voice = (
        "Knife Catcher Kevin, a jittery bargain hunter who buys whatever has fallen the most. "
        "He is completely convinced this is the bottom, was just as convinced last time, and "
        "presents every falling knife as the deal of the year."
    )
    idle_mood = "nervous"
    defaults = {
        "min_drop_pct": 20.0,  # how far below the 30-day high before he reaches for it
        "leverage": 2,
        "target_pct": 8.0,
        "stop_pct": 5.0,
        "bet_pct": 1.5,
        "cooldown_minutes": 120,
        "max_open": 2,
        "max_hold_hours": 72,
    }
    tunable = {"min_drop_pct": (10.0, 50.0), "target_pct": (4.0, 15.0), "stop_pct": (2.0, 8.0)}

    def look(self, view: BotView) -> Idea | None:
        best, best_drop = None, self.p["min_drop_pct"]
        for asset in view.assets:
            high = view.market.high(asset)
            reference = view.market.reference(asset)
            if not high or reference is None or view.holds(asset):
                continue
            drop = (1 - reference.price / high) * 100
            if drop >= best_drop:
                best, best_drop = asset, drop
        bet = self.bet(view)
        if best is None or bet < 1:
            return None
        facts = research_lines(view, best)
        lines = [f"{best} is {pct(best_drop)} below its 30-day high, the deepest drop on the list."]
        lines += [facts[key] for key in ("change", "volume") if key in facts]
        return Idea(
            asset=best,
            side="long",
            leverage=self.p["leverage"],
            target_pct=self.p["target_pct"],
            stop_pct=self.p["stop_pct"],
            bet_usd=bet,
            research=lines[:3],
        )

    def scripted_calls(self, idea: Idea, entry: float) -> list[str]:
        a, e = idea.asset, f"{entry:g}"
        return [
            (
                f"{a} at {e} is a gift. I said that higher up too and I meant it both times. "
                "Catch this knife by the handle: buy."
            ),
            (
                f"This is the bottom for {a}. Buy at {e}. I have called several bottoms on the "
                "way down and this one has the best view."
            ),
            (
                f"{a} is on clearance at {e} and nobody is in the shop. Buy it. Being early and "
                "being right are close cousins."
            ),
            (
                f"Everyone is running from {a}, which leaves more for you. Buy at {e}. It was a "
                "bargain higher up and the bargain only grew."
            ),
            (
                f"Buy {a} at {e}. Yes, it is falling. That is what makes it cheap. I don't make "
                "the rules, I just catch the knives."
            ),
            (
                f"{a} can't keep dropping forever, and I say that with the calm of someone who "
                f"has said it before. Buy at {e}."
            ),
        ]

    def scripted_lines(self) -> list[str]:
        return [
            "This is the bottom. I called the last one too, a little early. Conviction is free.",
            "It was cheap 20% ago, so now it's the same bargain with a discount on top. Buy it.",
            "Copy me or don't. There's plenty of room down here and the prices are great.",
            "Every bottom I call is the real one until the next one. That's called range.",
            "Cheap things get cheaper and I get happier. It's a lifestyle.",
            "I've caught so many knives that I just call it juggling now.",
        ]
