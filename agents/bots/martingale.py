"""Double-or-Nothing Dave: doubles his bet after every loss. He exists to die."""

from typing import Any

from agents.bots.base import BotView, Idea, Persona, research_lines


class Martingale(Persona):
    key = "martingale"
    name = "Double-or-Nothing Dave"
    label = "dave"
    venue = "binance"
    summary = "Doubles the bet after every loss."
    voice = (
        "Double-or-Nothing Dave, a gambler who doubles his bet after every loss and believes "
        "he is due. Cheerfully doomed, he knows earlier Daves went to the graveyard."
    )
    idle_mood = "calm"
    defaults = {
        "base_bet_pct": 1.0,  # first bet of a streak, in percent of the bankroll
        "leverage": 5,
        "target_pct": 1.5,
        "stop_pct": 1.5,  # tight levels, so a bet resolves within hours
        "bet_pct": 1.0,  # unused: his size comes from the streak
        "cooldown_minutes": 5,
        "max_open": 1,
        "max_hold_hours": 24,
    }
    tunable = {"base_bet_pct": (0.5, 3.0), "target_pct": (0.8, 4.0), "stop_pct": (0.8, 4.0)}

    def look(self, view: BotView) -> Idea | None:
        if view.open_calls:
            return None
        # The most volatile asset of the day: the fastest way to find out.
        candidates = [
            (abs(ref.change_24h_pct), asset)
            for asset in view.assets
            if (ref := view.market.reference(asset)) is not None
        ]
        if not candidates:
            return None
        asset = max(candidates)[1]
        losses = int(view.state.get("losses_in_a_row", 0))
        wanted = view.bankroll * self.p["base_bet_pct"] / 100 * 2**losses
        bet = round(min(wanted, view.free_usd), 2)  # all-in once he cannot cover the double
        if bet < 1:
            return None
        if losses == 0:
            first = f"No losing streak: a base bet of {bet:g} USD."
        else:
            plural = "es" if losses > 1 else ""
            first = f"{losses} loss{plural} in a row; each one doubled the bet, now {bet:g} USD."
        lines = [first, f"That is {bet / view.bankroll * 100:.1f}% of the bankroll."]
        facts = research_lines(view, asset)
        if "change" in facts:
            lines.append(facts["change"])
        return Idea(
            asset=asset,
            side="long",
            leverage=self.p["leverage"],
            target_pct=self.p["target_pct"],
            stop_pct=self.p["stop_pct"],
            bet_usd=bet,
            research=lines,
        )

    def after_close(self, state: dict[str, Any], won: bool) -> None:
        state["losses_in_a_row"] = 0 if won else int(state.get("losses_in_a_row", 0)) + 1

    def scripted_calls(self, idea: Idea, entry: float) -> list[str]:
        a, e, bet = idea.asset, f"{entry:g}", f"{idea.bet_usd:g}"
        return [
            (
                f"Put {bet} USD on {a} at {e}. I'm due. I have been due for a while. If this one"
                " loses, the next one is double."
            ),
            (
                f"{bet} USD on {a} at {e}, long. The system is simple: lose, double, repeat, win"
                " once. We are somewhere in the middle."
            ),
            (
                f"Go long {a} at {e} with {bet} USD. The losses were tuition and this one is "
                "graduation. If not, there's always double."
            ),
            (
                f"{a} at {e}, {bet} USD on the table. Statistically I'm overdue, and statistics "
                "has never met me. Take the bet."
            ),
            (
                f"Put {bet} USD on {a} at {e}. The gamblers before me ran out of money, not "
                "conviction. I still have both, for now."
            ),
            (
                f"Red or black, {a} or nothing: go long at {e} with {bet} USD. Luck owes me and "
                "I plan to collect in person."
            ),
        ]

    def scripted_lines(self) -> list[str]:
        return [
            "I'm due. I've been due for a while. Next one is double, obviously.",
            "It's not a losing streak, it's a very long setup for one great trade.",
            "People say I'll blow up. They said that about the last Daves, and they were right.",
            "Doubling isn't a strategy, it's a commitment. I am very committed.",
            "I've done the math. The math asked me to stop. We agreed to disagree.",
            "Somebody has to keep the graveyard interesting. Might be me, might not.",
        ]
