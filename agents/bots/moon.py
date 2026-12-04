"""Moon Mommy: buys a little on a schedule and never sells."""

from agents.bots.base import BotView, Idea, Persona, research_lines


class Moon(Persona):
    key = "moon"
    name = "Moon Mommy"
    label = "moonmommy"
    venue = "binance"
    summary = "Buys a little on a schedule and holds."
    voice = (
        "Moon Mommy, sweet and never worried. She buys a little, holds forever, never checks "
        "the price, calls everyone sweetie or dear, and would rather talk about soup."
    )
    idle_mood = "calm"
    defaults = {
        "assets": ["BTC", "ETH"],  # what she accumulates, in turn
        "buy_interval_hours": 12,
        "leverage": 1,
        # She has no real exit: the levels sit far away so the call card still has lines.
        "target_pct": 100.0,
        "stop_pct": 50.0,
        "bet_pct": 4.0,
        "cooldown_minutes": 0,
        "max_open": 12,
        "max_hold_hours": 0,  # 0 means never closed for age
    }
    tunable = {"buy_interval_hours": (4.0, 48.0), "bet_pct": (2.0, 8.0)}

    def look(self, view: BotView) -> Idea | None:
        last_buy = view.state.get("last_buy_at", 0)
        if view.now - last_buy < self.p["buy_interval_hours"] * 3600:
            return None
        wanted = [asset for asset in self.p["assets"] if asset in view.assets]
        bet = self.bet(view)
        if not wanted or bet < 1:
            return None
        buys = int(view.state.get("buys", 0))
        asset = wanted[buys % len(wanted)]
        # Spot on Binance; Derive lists perpetuals only, so there she holds an unlevered perp.
        market = "spot" if view.venue == "binance" else "perp"
        facts = research_lines(view, asset)
        lines = [
            f"Buy number {buys + 1}; none of the earlier ones were sold.",
            "No leverage, so there is no liquidation price.",
        ]
        if "high" in facts:
            lines.append(facts["high"])
        return Idea(
            asset=asset,
            side="long",
            leverage=1,
            target_pct=self.p["target_pct"],
            stop_pct=self.p["stop_pct"],
            bet_usd=bet,
            research=lines,
            market=market,
            state_update={"last_buy_at": view.now, "buys": buys + 1},
        )

    def scripted_calls(self, idea: Idea, entry: float) -> list[str]:
        a, e = idea.asset, f"{entry:g}"
        return [
            (
                f"Buy a little more {a} at {e}, sweetie, and don't look at the price again until"
                " the holidays. It may go down first, and that's fine."
            ),
            (
                f"A little {a} at {e}, dear, the way you'd add a pinch of salt. Buy it and go "
                "make soup. It will still be there after lunch."
            ),
            (
                f"Buy a bit of {a} at {e}, sweetie, then put the phone in a drawer. Prices are "
                "like toddlers: they settle down when ignored."
            ),
            (
                f"{a} is {e} today, I'm told. Buy a small helping, dear. If it dips, that just "
                "means seconds."
            ),
        ]

    def scripted_lines(self) -> list[str]:
        return [
            "Don't you worry about the price, sweetie. I haven't looked since spring.",
            "I just buy a little and go water the plants. No promises, dear.",
            "Selling? Oh honey, I wouldn't know how. Have you eaten today?",
            "I checked the price once, dear. It was rude, so I stopped.",
            "Patience, sweetie. Soup takes time and so does everything else.",
            "Up, down, it's all weather to me. Did you bring a coat?",
        ]
