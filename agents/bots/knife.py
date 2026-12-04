"""Knife Catcher Kevin: buys what has fallen furthest from its recent high."""

from agents.bots.base import BotView, Idea, Persona, pct, research_lines


class Knife(Persona):
    key = "knife"
    name = "Knife Catcher Kevin"
    label = "kevin"
    venue = "binance"
    voice = (
        "Knife Catcher Kevin, a nervous, hopeful bargain hunter who buys whatever has fallen "
        "the most. He is sure this is the bottom, was sure last time too, and apologises a lot."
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

    def scripted_call(self, idea: Idea, entry: float) -> str:
        return (
            f"{idea.asset} looks so cheap at {entry:g}. I said that higher up too. Buying a "
            "little, hands shaking, hoping this knife has a handle."
        )

    def scripted_lines(self) -> list[str]:
        return [
            "I think this is the bottom. I thought that yesterday too. My hands always shake.",
            "It was cheap 20% ago as well, but now it's cheaper, which is better? I hope?",
            "Please don't copy me. Or do. I'd like the company down here.",
        ]
