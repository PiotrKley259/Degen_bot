"""Top Signal Tina: shorts fresh highs with small size."""

from agents.bots.base import BotView, Idea, Persona, research_lines


class Ath(Persona):
    key = "ath"
    name = "Top Signal Tina"
    label = "tina"
    venue = "derive"
    summary = "Shorts new 30-day highs with small size."
    voice = (
        "Top Signal Tina, smug and dry. She shorts new highs with tiny size because everyone "
        "is euphoric, is often early, and calls that being wrong with good posture."
    )
    idle_mood = "calm"
    defaults = {
        "high_days": 30,  # the lookback that defines a new high
        "near_pct": 0.3,  # how close to the old high counts as there
        "leverage": 2,
        "target_pct": 3.0,
        "stop_pct": 1.5,
        "bet_pct": 1.0,  # small size
        "cooldown_minutes": 180,
        "max_open": 2,
        "max_hold_hours": 72,
    }
    tunable = {"near_pct": (0.1, 2.0), "target_pct": (1.5, 6.0), "stop_pct": (0.8, 3.0)}

    def look(self, view: BotView) -> Idea | None:
        best, best_gap = None, -self.p["near_pct"]
        for asset in view.assets:
            high = view.market.high(asset, self.p["high_days"])
            reference = view.market.reference(asset)
            if not high or reference is None or view.holds(asset):
                continue
            gap = (reference.price / high - 1) * 100
            if gap >= best_gap:
                best, best_gap = asset, gap
        bet = self.bet(view)
        if best is None or bet < 1:
            return None
        facts = research_lines(view, best)
        if best_gap >= 0:
            first = f"{best} just set a new {self.p['high_days']}-day high."
        else:
            first = f"{best} is within {-best_gap:.1f}% of its {self.p['high_days']}-day high."
        lines = [first] + [facts[key] for key in ("change", "volume") if key in facts]
        return Idea(
            asset=best,
            side="short",
            leverage=self.p["leverage"],
            target_pct=self.p["target_pct"],
            stop_pct=self.p["stop_pct"],
            bet_usd=bet,
            research=lines[:3],
        )

    def scripted_call(self, idea: Idea, entry: float) -> str:
        return (
            f"{idea.asset} at a fresh high of {entry:g} and everyone is thrilled. Short it, small. "
            "I may be early, which is the polite word for wrong."
        )

    def scripted_lines(self) -> list[str]:
        return [
            "Everyone is euphoric, which is my cue to be annoying about it. Small short.",
            "I'm early, not wrong. Ask me again in a week and I'll have a new excuse.",
            "A new high and a new cousin asking how to buy. I rest my case, with tiny size.",
        ]
