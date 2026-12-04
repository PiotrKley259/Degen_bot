"""Choo-Choo Chad: buys the biggest liquid gainer of the day."""

from agents.bots.base import BotView, Idea, Persona, pct, research_lines


class Train(Persona):
    key = "train"
    name = "Choo-Choo Chad"
    label = "chad"
    venue = "derive"
    summary = "Buys whatever pumped the most today."
    voice = (
        "Choo-Choo Chad, a loud gym bro who buys whatever pumped today. He chases green "
        "candles, calls everyone bro, compares trades to lifting, and happily admits he "
        "usually buys the top."
    )
    idle_mood = "happy"
    defaults = {
        "min_gain_pct": 3.0,  # 24h gain needed to board the train
        "min_volume_usd": 50_000_000,  # what counts as liquid
        "leverage": 3,
        "target_pct": 4.0,
        "stop_pct": 2.0,
        "bet_pct": 2.5,
        "cooldown_minutes": 90,
        "max_open": 1,
        "max_hold_hours": 48,
    }
    tunable = {"min_gain_pct": (1.5, 8.0), "target_pct": (2.0, 8.0), "stop_pct": (1.0, 4.0)}

    def look(self, view: BotView) -> Idea | None:
        best, best_gain = None, self.p["min_gain_pct"]
        for asset in view.assets:
            reference = view.market.reference(asset)
            if reference is None or view.holds(asset):
                continue
            if (reference.volume_24h_usd or 0) < self.p["min_volume_usd"]:
                continue
            if reference.change_24h_pct >= best_gain:
                best, best_gain = asset, reference.change_24h_pct
        bet = self.bet(view)
        if best is None or bet < 1:
            return None
        facts = research_lines(view, best)
        lines = [
            f"{best} is up {pct(best_gain)} in 24h, the biggest gainer of {len(view.assets)} "
            "watched assets."
        ]
        lines += [facts[key] for key in ("volume", "high") if key in facts]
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
        a, e, lev = idea.asset, f"{entry:g}", f"{idea.leverage:g}"
        return [
            (
                f"{a} is pumping and I am not asking why. Go long at {e}, {lev}x. I usually call"
                " the top, bro, so plan accordingly."
            ),
            (
                f"Green candle on {a}, bro. That's the whole analysis. Go long at {e}, {lev}x, "
                "and lift with your legs."
            ),
            (
                f"Bro. {a}. It went up today, so it goes up tomorrow, that's physics. Long at "
                f"{e}, {lev}x."
            ),
            (
                f"Leg day is optional, {a} is not. Go long at {e} with {lev}x and spot me if it "
                "gets heavy."
            ),
            (
                f"Everybody is already in {a}, which is exactly why you get in too. Long at {e},"
                f" {lev}x, bro. Tops are a mindset."
            ),
            (
                f"{a} just hit a personal best and I respect that. Go long at {e}, {lev}x. No "
                "warm-up, bro."
            ),
        ]

    def scripted_lines(self) -> list[str]:
        return [
            "Bro, every candle I buy is the top. That is my whole thing. Still not selling.",
            "I don't read charts, I read vibes, and the vibes are green. Usually I'm wrong.",
            "If it's pumping, buy it. If it dumps after, that's a problem for tomorrow, bro.",
            "Risk management is like leg day, bro: I know I should.",
            "Charts are just cardio for your eyes. Buy the green one.",
            "My record? Bro, we don't count the reps that failed.",
        ]
