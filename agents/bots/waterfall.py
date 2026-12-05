"""Waterfall: shorts the biggest liquid 24-hour loser."""

from agents.bots.base import BotView, Idea, Persona, pct, research_lines


class Waterfall(Persona):
    key = "waterfall"
    name = "Waterfall"
    label = "waterfall"
    venue = "derive"
    summary = "Shorts the biggest liquid loser of the day."
    voice = "A dry, self-mocking trader who shorts falling prices and knows a bounce can hurt."
    idle_mood = "calm"
    defaults = {
        "min_drop_pct": 3.0,
        "min_volume_usd": 50_000_000,
        "leverage": 3,
        "target_pct": 4.0,
        "stop_pct": 2.0,
        "bet_pct": 2.5,
        "cooldown_minutes": 90,
        "max_open": 1,
        "max_hold_hours": 48,
    }
    tunable = {"min_drop_pct": (1.5, 8.0), "target_pct": (2.0, 8.0), "stop_pct": (1.0, 4.0)}

    def look(self, view: BotView) -> Idea | None:
        best, best_drop = None, self.p["min_drop_pct"]
        for asset in view.assets:
            reference = view.market.reference(asset)
            if reference is None or reference.change_24h_pct is None or view.holds(asset):
                continue
            if (reference.volume_24h_usd or 0) < self.p["min_volume_usd"]:
                continue
            drop = -reference.change_24h_pct
            if drop >= best_drop:
                best, best_drop = asset, drop
        bet = self.bet(view)
        if best is None or bet < 1:
            return None
        facts = research_lines(view, best)
        lines = [
            f"{best} is down {pct(best_drop)} in 24h, the biggest loser of "
            f"{len(view.assets)} watched assets."
        ]
        lines += [facts[key] for key in ("volume", "high") if key in facts]
        return Idea(
            asset=best,
            side="short",
            leverage=self.p["leverage"],
            target_pct=self.p["target_pct"],
            stop_pct=self.p["stop_pct"],
            bet_usd=bet,
            research=lines[:3],
        )

    def scripted_calls(self, idea: Idea, entry: float) -> list[str]:
        return [
            f"{idea.asset} is falling. Short at {entry:g}, {idea.leverage:g}x. Mind the bounce.",
            f"{idea.asset} is down. Short at {entry:g}, {idea.leverage:g}x. Mind the bottom.",
            f"Short {idea.asset} at {entry:g}, {idea.leverage:g}x. The waterfall may flow back up.",
            f"Red candles on {idea.asset}. Short at {entry:g} with {idea.leverage:g}x.",
        ]

    def scripted_lines(self) -> list[str]:
        return [
            "I follow the falling candles. Sometimes they follow me back up.",
            "The chart is red, and my stop is ready for the bounce.",
            "Gravity is my research department. It has made mistakes.",
            "I follow the red candles all the way down.",
            "My favorite direction is down, and I have a stop ready.",
            "The trend is falling and I am following it.",
        ]
