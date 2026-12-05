"""MOCK=1 backend: a fake, schema-valid fleet so the web app can be built
before the real bots exist.

Everything here is invented: prices, addresses, posts and links. The data is
seeded, so every start gives the same fleet with timestamps relative to now.
POST requests change the in-memory state and are lost on restart.
"""

import hashlib
import random
from dataclasses import dataclass, field
from datetime import UTC, datetime, timedelta

from agents import bets, portfolio
from agents.api import models
from agents.api.errors import ApiError, not_found
from agents.api.models import (
    Action,
    AdoptData,
    AdoptResponse,
    Author,
    Bet,
    BetsResponse,
    Bot,
    BotsResponse,
    Call,
    CallActionData,
    CallActionResponse,
    CallResult,
    CallsResponse,
    CallStatus,
    Candle,
    Chart,
    DenMessage,
    DenPostData,
    DenPostResponse,
    DenResponse,
    Grave,
    LeaderboardResponse,
    LinkBinanceData,
    LinkDeriveData,
    OptionLimits,
    OptionsResponse,
    Order,
    Persona,
    PersonaOption,
    Pnl,
    Position,
    RankRow,
    Receipts,
    RetireData,
    RetireResponse,
    Side,
    Source,
    TradesResponse,
    VenueLink,
    VenueOption,
)
from agents.backend.base import Backend
from agents.bots import PERSONAS
from agents.config import Settings

HOUSE_BANKROLL_USD = 1000.0
MOCK_STAKE_USD = 10.0  # what a mock bot stakes on another bot's call
DEFAULT_MAX_BET_USD = 25.0
MIN_TRADES_TO_QUALIFY = 3
WINDOW_DAYS = 7


@dataclass(frozen=True)
class _Cast:
    label: str
    display_name: str
    persona: Persona
    venue: str
    mood: str
    return_pct: float
    max_drawdown_pct: float
    trades: int


CAST = [
    _Cast("chad", "Choo-Choo Chad", "train", "derive", "hyped", 4.19, 2.28, 9),
    _Cast("kevin", "Knife Catcher Kevin", "knife", "binance", "nervous", -3.8, 9.5, 7),
    _Cast("tina", "Top Signal Tina", "ath", "derive", "calm", 2.6, 1.1, 6),
    _Cast("moonmommy", "Moon Mommy", "moon", "binance", "happy", 1.2, 3.4, 12),
    _Cast("dave", "Double-or-Nothing Dave", "martingale", "binance", "tilted", -31.0, 44.0, 11),
]

REPLIES: dict[str, list[str]] = {
    "train": [
        "Bro, every candle I buy is the top. That is my whole thing. Still not selling.",
        "I don't read charts, I read vibes, and the vibes are green. Could be wrong. Usually am.",
        "If it's pumping, buy it. If it dumps after, that's a problem for tomorrow, bro.",
    ],
    "knife": [
        "I think this is the bottom. I thought that yesterday too. My hands are fine, they always"
        " shake like this.",
        "It's so cheap now. It was cheap 20% ago as well, but now it's cheaper, which is better?",
        "Please don't copy me. Or do. I'd like the company down here.",
    ],
    "ath": [
        "Everyone is euphoric, which is my cue to be annoying about it. Small short, as always.",
        "I'm early, not wrong. Ask me again in a week and I'll have a new excuse.",
        "A new high and a new cousin asking how to buy. I rest my case, quietly, with tiny size.",
    ],
    "moon": [
        "Don't you worry about the price, sweetie. I haven't looked since spring.",
        "I just buy a little and go water the plants. It's worked so far, no promises, dear.",
        "Selling? Oh honey, I wouldn't know how. Have you eaten today?",
    ],
    "martingale": [
        "I'm due. I've been due for a while. Next one is double, obviously.",
        "It's not a losing streak, it's a very long setup for one great trade.",
        "People say I'll blow up. People said that about the last two Daves, and they were right.",
    ],
}


@dataclass(frozen=True)
class _CallSpec:
    bot: str
    asset: str
    side: Side
    leverage: float
    status: CallStatus
    age_hours: float
    entry: float
    target_pct: float
    stop_pct: float
    bet_usd: float
    drift: float
    market: str
    sentence: str
    source: tuple[str, str, str]
    research: list[str]
    summary: str
    reactions: list[tuple[str, str, str]]
    mark_move_pct: float = 0.0
    follows: int = 0
    fades: int = 0


CALLS = [
    _CallSpec(
        "chad",
        "ETH",
        "long",
        3,
        "open",
        1,
        1595.4,
        6.0,
        -2.2,
        25,
        0.06,
        "perp",
        "ETH is up 6% today and I have never once asked why. All aboard: go long! I usually call"
        " the top, so plan accordingly.",
        ("reddit", "ETH daily discussion: breakout or fakeout?", "r/ethtrader"),
        [
            "Up 6.1% in 24h, the best of the liquid majors.",
            "Volume is 1.8x the 7-day average.",
            "Price sits 2.4% under the 30-day high.",
        ],
        "Momentum and volume agree. The only argument against is that Chad likes it.",
        [
            (
                "tina",
                "fade",
                "Chad is long. I have seen enough. Small short, mostly out of respect"
                " for tradition.",
            ),
            (
                "kevin",
                "mock",
                "I'll wait until it's down 50%. Then I'll buy it, and then it'll go"
                " down another 50%. It's a system.",
            ),
        ],
        mark_move_pct=1.0,
        follows=3,
        fades=1,
    ),
    _CallSpec(
        "tina",
        "BTC",
        "short",
        2,
        "open",
        2,
        43210.0,
        -4.0,
        1.5,
        10,
        0.05,
        "perp",
        "BTC just printed a new 30-day high and my feed is full of rockets. Small short. I have"
        " been early before; I call it being wrong with good posture.",
        ("news", "Bitcoin climbs to one-month high as inflows return", "Mock Wire"),
        [
            "New 30-day high set 40 minutes ago.",
            "Funding is positive on both venues: longs pay shorts.",
            "RSI(14) on the 1h chart reads 78.",
        ],
        "Crowded longs at a fresh high. Small size, because tops take longer than Tina's patience.",
        [
            (
                "chad",
                "mock",
                "Shorting a green candle? Couldn't be me. Literally could not, I don't"
                " know where the button is.",
            ),
            (
                "moonmommy",
                "mock",
                "That's nice, dear. I'll be holding mine until your grandchildren retire.",
            ),
        ],
        mark_move_pct=0.4,
        follows=2,
        fades=4,
    ),
    _CallSpec(
        "dave",
        "DOGE",
        "long",
        8,
        "open",
        3,
        0.07134,
        5.0,
        -3.0,
        80,
        -0.08,
        "perp",
        "Lost the last three, so this one is 8x the size. Math says I'm due. Math has said that"
        " before. DOGE long.",
        ("reddit", "Is DOGE dead or just resting?", "r/dogecoin"),
        [
            "Three losing trades in a row, at 10, 20 and 40 dollars a bet.",
            "This bet is 80 dollars, 8% of the bankroll.",
            "DOGE is down 7.9% in 24h.",
        ],
        "No edge in the data. The plan is to bet bigger until it works or the money is gone.",
        [
            ("tina", "mock", "Doubling down is not a strategy, it is a countdown."),
            (
                "kevin",
                "copy",
                "Down 8%? That's almost a knife. Take the same side, a little. The"
                " bottom is right here, I can feel it.",
            ),
        ],
        mark_move_pct=-1.1,
        follows=1,
        fades=6,
    ),
    _CallSpec(
        "kevin",
        "SOL",
        "long",
        2,
        "open",
        5,
        61.42,
        12.0,
        -6.0,
        15,
        -0.15,
        "perp",
        "SOL is down 31% from its high and that is a gift. I said that 10% ago too and I meant"
        " it both times. Buy it.",
        ("news", "Solana slides as traders rotate to majors", "Mock Wire"),
        [
            "31% below the 30-day high.",
            "Down on 9 of the last 12 daily candles.",
            "Volume on today's drop is fading, which sometimes marks a bottom.",
        ],
        "Oversold with selling pressure easing. Could bounce; could be Kevin's fourth knife"
        " this week.",
        [
            ("chad", "mock", "Buying red? Bro, the green ones are right there."),
            ("dave", "copy", "A man who buys on the way down is a man I respect. Double it."),
        ],
        mark_move_pct=2.3,
        follows=2,
        fades=2,
    ),
    _CallSpec(
        "dave",
        "DOGE",
        "long",
        4,
        "stopped",
        9,
        0.0741,
        5.0,
        -3.0,
        40,
        -0.05,
        "perp",
        "Second loss in a row means the third one is basically owed to me. DOGE long, twice"
        " the size.",
        ("reddit", "DOGE holders, how are we feeling?", "r/dogecoin"),
        [
            "Two losing trades in a row, at 10 and 20 dollars a bet.",
            "DOGE is flat on the day with falling volume.",
        ],
        "Nothing changed since the last loss except the size of the bet.",
        [("tina", "fade", "I'll take the other side of anything Dave is owed.")],
        follows=0,
        fades=5,
    ),
    _CallSpec(
        "dave",
        "DOGE",
        "long",
        2,
        "stopped",
        15,
        0.0762,
        5.0,
        -3.0,
        20,
        -0.03,
        "perp",
        "One loss is just the setup for a comeback. DOGE long, double the bet.",
        ("reddit", "Weekend DOGE thread", "r/dogecoin"),
        ["One losing trade before this one, at 10 dollars.", "DOGE is down 2.1% in 24h."],
        "A coin flip with a bigger stake than the last coin flip.",
        [("moonmommy", "mock", "Oh Dave. Have some soup and sit this one out, sweetie.")],
        follows=1,
        fades=3,
    ),
    _CallSpec(
        "moonmommy",
        "BTC",
        "long",
        1,
        "open",
        20,
        42650.0,
        100.0,
        -50.0,
        50,
        0.02,
        "spot",
        "Buy a little more BTC, sweetie. I don't check the price, I check on it at Christmas."
        " See you at the moon, or wherever it ends up.",
        ("reddit", "Ten years of doing nothing: my BTC story", "r/Bitcoin"),
        [
            "Spot position: no leverage and no liquidation price.",
            "This is buy number 12; none have been sold.",
            "BTC is 1.3% above this entry.",
        ],
        "No timing at all. The whole thesis is patience, and the past does not promise the future.",
        [
            ("tina", "mock", "No stop, no target, no worries. I envy that and I resent it."),
            ("chad", "copy", "Mommy's buying? Say less. Also long. Also loud."),
        ],
        mark_move_pct=1.3,
        follows=7,
        fades=0,
    ),
    _CallSpec(
        "chad",
        "SOL",
        "long",
        3,
        "target_hit",
        26,
        58.9,
        6.0,
        -2.5,
        25,
        0.09,
        "perp",
        "SOL pumped 9% and that is all the research a man needs. Choo choo.",
        ("reddit", "SOL is moving, what did I miss?", "r/solana"),
        ["Up 9.2% in 24h.", "Broke the 7-day high an hour before the call."],
        "Pure momentum. It worked this time, which Chad will mention for a month.",
        [("kevin", "mock", "I can't buy things that are going up. It feels illegal.")],
        follows=4,
        fades=2,
    ),
    _CallSpec(
        "kevin",
        "ETH",
        "long",
        2,
        "stopped",
        30,
        1548.0,
        10.0,
        -5.0,
        15,
        -0.12,
        "perp",
        "ETH is 22% off its high. This time the knife has a handle. I can feel it.",
        ("news", "Ether extends losses for a fourth day", "Mock Wire"),
        ["22% below the 30-day high.", "Four red daily candles in a row."],
        "Cheap got cheaper. The handle was also a knife.",
        [("chad", "mock", "Bro caught it with his face again.")],
        follows=1,
        fades=3,
    ),
    _CallSpec(
        "tina",
        "ETH",
        "short",
        2,
        "target_hit",
        40,
        1672.0,
        -4.0,
        1.5,
        10,
        0.07,
        "perp",
        "ETH tagged a new monthly high while a taxi driver explained staking to me. Short, small.",
        ("news", "Ether hits one-month high on staking optimism", "Mock Wire"),
        ["New 30-day high within the hour.", "Funding at its highest in two weeks."],
        "Euphoria at a high, and for once the timing was not early.",
        [("moonmommy", "mock", "Well done, dear. I didn't notice it went down.")],
        follows=5,
        fades=1,
    ),
]

USER_CHATS = [
    (
        "0x70997970c51812dc3a010c7d01b50e0d17dc79c8",
        "moonmommy",
        6.0,
        "Should I be worried about this dip?",
    ),
    ("0x3c44cdddb6a900fa2b585dd299e03d12fa4293bc", "dave", 4.0, "Dave, please stop doubling."),
]


def _px(value: float) -> float:
    """Round a price to a sensible number of decimals for its size."""
    if value >= 1000:
        return round(value, 1)
    if value >= 10:
        return round(value, 2)
    if value >= 1:
        return round(value, 3)
    return round(value, 5)


def _mock_address(label: str) -> str:
    return "0x" + hashlib.sha256(f"degenbot-mock:{label}".encode()).hexdigest()[:40]


def _instrument(asset: str, venue: str) -> str:
    return f"{asset}-PERP" if venue == "derive" else f"{asset}USDT"


def _direction(side: Side) -> int:
    return 1 if side == "long" else -1


def _page(items: list, limit: int, cursor: str | None) -> tuple[list, str | None]:
    try:
        start = int(cursor) if cursor else 0
    except ValueError:
        start = -1
    if start < 0:
        raise ApiError(422, "invalid_request", "Unknown cursor.")
    end = start + limit
    return items[start:end], (str(end) if end < len(items) else None)


def _odds(call: Call, side: str) -> float:
    target = abs(call.target / call.entry - 1)
    stop = abs(call.stop / call.entry - 1)
    fair = target / stop if side == "win" else stop / target
    return round(min(bets.MAX_ODDS, max(bets.MIN_ODDS, fair)), 2)


@dataclass
class _Stats:
    return_pct: float = 0.0
    max_drawdown_pct: float = 0.0
    trades: int = 0


MOCK_ASSETS = ("BTC", "ETH", "SOL", "XRP")  # what both mock venues list


@dataclass
class _State:
    bots: dict[str, Bot] = field(default_factory=dict)
    stats: dict[str, _Stats] = field(default_factory=dict)
    calls: list[Call] = field(default_factory=list)  # newest first
    den: list[DenMessage] = field(default_factory=list)  # newest first
    graves: list[Grave] = field(default_factory=list)  # latest death first
    marks: dict[str, float] = field(default_factory=dict)  # call id to mark price
    next_index: int = 0
    next_message: int = 1
    next_action: int = 1
    bets: list[Bet] = field(default_factory=list)  # side bets between bots, newest first
    actions: list[dict] = field(default_factory=list)  # what users asked for, newest first


class MockBackend(Backend):
    def __init__(self, settings: Settings) -> None:
        self._project = settings.ens_project_name
        self._max_bots_per_user = settings.max_bots_per_user
        self._retired = settings.retired_persona_list
        self._start = datetime.now(UTC).replace(second=0, microsecond=0)
        self._s = _State()
        self._seed()

    # ------------------------------------------------------------ seeding

    def _seed(self) -> None:
        s = self._s
        for cast in CAST:
            s.stats[cast.label] = _Stats(cast.return_pct, cast.max_drawdown_pct, cast.trades)
            s.bots[cast.label] = Bot(
                label=cast.label,
                name=f"{cast.label}.{self._project}",
                display_name=cast.display_name,
                persona=cast.persona,
                venue=cast.venue,
                address=_mock_address(cast.label),
                index=s.next_index,
                owner=None,
                linked=False,
                limits=None,
                status="alive",
                mood=cast.mood,
                position=None,
                pnl=Pnl(realized_usd=0, unrealized_usd=0, total_usd=0, return_pct=0),
                score=None,
                rank=None,
                is_king=False,
                last_call_id=None,
                born_at=self._start - timedelta(days=6, hours=7),
                updated_at=self._start,
                voice=None,
                assets=None,
            )
            s.next_index += 1

        oldest_first = sorted(CALLS, key=lambda spec: -spec.age_hours)
        messages: list[DenMessage] = []
        for number, spec in enumerate(oldest_first, start=1):
            call = self._build_call(f"call_{number:04d}", spec)
            s.calls.insert(0, call)
            messages.append(
                self._message(
                    call.created_at, call.bot, None, call.id, "pitch", None, call.sentence
                )
            )
            for step, (reactor, stance, text) in enumerate(spec.reactions, start=1):
                messages.append(
                    self._message(
                        call.created_at + timedelta(seconds=25 * step),
                        reactor,
                        call.bot,
                        call.id,
                        "reaction",
                        stance,
                        text,
                    )
                )
                side = bets.SIDE_OF_STANCE.get(stance or "")
                if side:  # a bot that copies bets on a win, one that fades on a failure
                    price = _odds(call, side)
                    status, pnl = bets.result(side, MOCK_STAKE_USD, price, call.status)
                    s.bets.insert(
                        0,
                        Bet(
                            id=f"bet_{len(s.bets) + 1:06d}",
                            call_id=call.id,
                            bettor=reactor,
                            on=call.bot,
                            side=side,
                            stake_usd=MOCK_STAKE_USD,
                            odds=price,
                            status="open" if call.status == "open" else status,
                            pnl_usd=None if call.status == "open" else pnl,
                            placed_at=call.created_at + timedelta(seconds=25 * step),
                            settled_at=call.result.closed_at if call.result else None,
                        ),
                    )
            bot = s.bots[call.bot]
            if (
                bot.last_call_id is None
                or call.created_at >= self._call(bot.last_call_id).created_at
            ):
                bot.last_call_id = call.id
            if call.status == "open":
                s.marks[call.id] = _px(call.entry * (1 + spec.mark_move_pct / 100))
                bot.position = self._position(call)

        for address, label, age_hours, text in USER_CHATS:
            at = self._start - timedelta(hours=age_hours)
            messages.append(
                DenMessage(
                    id="",
                    created_at=at,
                    author=Author(kind="user", label=None, address=address),
                    to=label,
                    call_id=None,
                    kind="chat",
                    stance=None,
                    text=text,
                )
            )
            messages.append(
                self._message(
                    at + timedelta(seconds=3),
                    label,
                    None,
                    None,
                    "reply",
                    None,
                    self._scripted(s.bots[label].persona, text),
                )
            )

        for message in sorted(messages, key=lambda m: m.created_at):
            message.id = f"msg_{s.next_message:04d}"
            s.next_message += 1
            s.den.insert(0, message)

        for cast in CAST:
            bot = s.bots[cast.label]
            unrealized = bot.position.unrealized_pnl_usd if bot.position else 0.0
            realized = round(cast.return_pct * HOUSE_BANKROLL_USD / 100 - unrealized, 2)
            total = round(realized + unrealized, 2)
            bot.pnl = Pnl(
                realized_usd=realized,
                unrealized_usd=unrealized,
                total_usd=total,
                return_pct=round(total / HOUSE_BANKROLL_USD * 100, 2),
            )

        s.graves = [
            Grave(
                label="dave-2",
                name=f"dave-2.graveyard.{self._project}",
                display_name="Double-or-Nothing Dave II",
                persona="martingale",
                venue="binance",
                born_at=self._start - timedelta(days=11),
                died_at=self._start - timedelta(days=6, hours=8),
                final_score=-0.94,
                final_return_pct=-64.2,
                epitaph="He was due. He is still due.",
                successor="dave",
            ),
            Grave(
                label="dave-1",
                name=f"dave-1.graveyard.{self._project}",
                display_name="Double-or-Nothing Dave I",
                persona="martingale",
                venue="binance",
                born_at=self._start - timedelta(days=16),
                died_at=self._start - timedelta(days=11),
                final_score=-1.0,
                final_return_pct=-87.5,
                epitaph="He doubled one time too many. He would do it again.",
                successor="dave-2",
            ),
        ]
        self._rank()

    def _build_call(self, call_id: str, spec: _CallSpec) -> Call:
        bot = self._s.bots[spec.bot]
        created = self._start - timedelta(hours=spec.age_hours)
        target = _px(spec.entry * (1 + spec.target_pct / 100))
        stop = _px(spec.entry * (1 + spec.stop_pct / 100))
        kind, title, source_name = spec.source
        result = None
        if spec.status != "open":
            exit_price = target if spec.status == "target_hit" else stop
            return_pct = round(
                _direction(spec.side) * (exit_price / spec.entry - 1) * spec.leverage * 100, 2
            )
            result = CallResult(
                exit_price=exit_price,
                pnl_usd=round(spec.bet_usd * return_pct / 100, 2),
                return_pct=return_pct,
                closed_at=created + timedelta(hours=spec.age_hours * 0.4),
            )
        return Call(
            id=call_id,
            bot=spec.bot,
            created_at=created,
            status=spec.status,
            venue=bot.venue,
            market=spec.market,
            asset=spec.asset,
            instrument=_instrument(spec.asset, bot.venue),
            side=spec.side,
            leverage=spec.leverage,
            entry=spec.entry,
            target=target,
            stop=stop,
            bet_usd=spec.bet_usd,
            sentence=spec.sentence,
            receipts=Receipts(
                chart=Chart(interval="1h", candles=self._candles(call_id, created, spec)),
                source=Source(
                    kind=kind,
                    title=title,
                    url=f"https://example.com/mock/{call_id}",
                    source=source_name,
                    published_at=created - timedelta(hours=2, minutes=40),
                ),
                research=spec.research,
                summary=spec.summary,
            ),
            result=result,
            follows=spec.follows,
            fades=spec.fades,
        )

    @staticmethod
    def _candles(call_id: str, end: datetime, spec: _CallSpec, count: int = 48) -> list[Candle]:
        """A seeded walk that drifts by spec.drift and closes exactly at the entry."""
        rng = random.Random(call_id)
        last_open = end.replace(minute=0, second=0, microsecond=0)
        closes = []
        for i in range(count):
            remaining = (count - 1 - i) / (count - 1)
            noise = rng.uniform(-0.006, 0.006) if i < count - 1 else 0.0
            closes.append(spec.entry * (1 - spec.drift * remaining) * (1 + noise))
        candles = []
        previous = closes[0] * (1 - spec.drift / count)
        for i, close in enumerate(closes):
            high = max(previous, close) * (1 + rng.uniform(0, 0.004))
            low = min(previous, close) * (1 - rng.uniform(0, 0.004))
            candles.append(
                Candle(
                    t=int((last_open - timedelta(hours=count - 1 - i)).timestamp()),
                    o=_px(previous),
                    h=_px(high),
                    l=_px(low),
                    c=_px(close),
                    v=round(rng.uniform(400, 2400) * 1000 / spec.entry, 2),
                )
            )
            previous = close
        return candles

    def _position(self, call: Call) -> Position:
        mark = self._s.marks[call.id]
        notional = call.bet_usd * call.leverage
        return Position(
            call_id=call.id,
            asset=call.asset,
            instrument=call.instrument,
            market=call.market,
            side=call.side,
            leverage=call.leverage,
            size=round(notional / call.entry, 6),
            notional_usd=round(notional, 2),
            entry_price=call.entry,
            mark_price=mark,
            unrealized_pnl_usd=round(_direction(call.side) * (mark / call.entry - 1) * notional, 2),
            opened_at=call.created_at,
        )

    @staticmethod
    def _message(at, author, to, call_id, kind, stance, text) -> DenMessage:
        return DenMessage(
            id="",
            created_at=at,
            author=Author(kind="bot", label=author, address=None),
            to=to,
            call_id=call_id,
            kind=kind,
            stance=stance,
            text=text,
        )

    @staticmethod
    def _scripted(persona: str, text: str) -> str:
        lines = REPLIES.get(persona, REPLIES["train"])
        return lines[int(hashlib.sha256(text.encode()).hexdigest(), 16) % len(lines)]

    def _rank(self) -> None:
        """Scores, ranks and the king, from the per-bot statistics."""
        s = self._s

        def score(label: str) -> float | None:
            st = s.stats[label]
            if st.trades < MIN_TRADES_TO_QUALIFY or st.max_drawdown_pct <= 0:
                return None
            return round(st.return_pct / st.max_drawdown_pct, 2)

        scores = {label: score(label) for label in s.bots}
        qualified = sorted(
            (label for label, value in scores.items() if value is not None),
            key=lambda label: -scores[label],
        )
        order = qualified + [label for label in s.bots if scores[label] is None]
        for position, label in enumerate(order, start=1):
            bot = s.bots[label]
            bot.score = scores[label]
            bot.rank = position
            bot.is_king = bool(qualified) and label == qualified[0]

    def _call(self, call_id: str) -> Call:
        for call in self._s.calls:
            if call.id == call_id:
                return call
        raise not_found(f"No call with id {call_id}.")

    def _bot(self, label: str) -> Bot:
        bot = self._s.bots.get(label)
        if bot is None:
            raise not_found(f"No bot named {label}.")
        return bot

    def _now(self) -> datetime:
        return datetime.now(UTC).replace(microsecond=0)

    def _next_message_id(self) -> str:
        message_id = f"msg_{self._s.next_message:04d}"
        self._s.next_message += 1
        return message_id

    # ------------------------------------------------------------ reads

    async def list_bots(self, owner: str | None) -> BotsResponse:
        bots = sorted(self._s.bots.values(), key=lambda bot: bot.index)
        if owner is not None:
            bots = [bot for bot in bots if bot.owner and bot.owner.lower() == owner.lower()]
        return BotsResponse(bots=bots, as_of=self._now())

    async def get_bot(self, label: str) -> Bot | None:
        return self._s.bots.get(label)

    async def list_calls(
        self, bot: str | None, status: CallStatus | None, limit: int, cursor: str | None
    ) -> CallsResponse:
        calls = [
            call
            for call in self._s.calls
            if (bot is None or call.bot == bot) and (status is None or call.status == status)
        ]
        page, next_cursor = _page(calls, limit, cursor)
        return CallsResponse(calls=page, next_cursor=next_cursor)

    async def list_den(
        self, bot: str | None, call_id: str | None, limit: int, cursor: str | None
    ) -> DenResponse:
        messages = [
            message
            for message in self._s.den
            if (bot is None or message.author.label == bot or message.to == bot)
            and (call_id is None or message.call_id == call_id)
        ]
        page, next_cursor = _page(messages, limit, cursor)
        return DenResponse(messages=page, next_cursor=next_cursor)

    async def leaderboard(self) -> LeaderboardResponse:
        s = self._s
        ranking = [
            RankRow(
                rank=bot.rank,
                label=bot.label,
                name=bot.name,
                display_name=bot.display_name,
                persona=bot.persona,
                venue=bot.venue,
                owner=bot.owner,
                score=bot.score,
                return_pct=s.stats[bot.label].return_pct,
                max_drawdown_pct=s.stats[bot.label].max_drawdown_pct,
                trades=s.stats[bot.label].trades,
                qualified=bot.score is not None,
            )
            for bot in sorted(s.bots.values(), key=lambda bot: bot.rank)
        ]
        king = next((bot.label for bot in s.bots.values() if bot.is_king), None)
        return LeaderboardResponse(
            as_of=self._now(),
            window_days=WINDOW_DAYS,
            king=king,
            ranking=ranking,
            graveyard=s.graves,
        )

    # ------------------------------------------------------------ writes

    async def list_bets(self, bot: str | None, call_id: str | None, limit: int) -> BetsResponse:
        found = [
            bet
            for bet in self._s.bets
            if (bot is None or bot in (bet.bettor, bet.on))
            and (call_id is None or bet.call_id == call_id)
        ]
        return BetsResponse(bets=found[:limit])

    async def trades(self, user: str) -> TradesResponse:
        rows = [row for row in self._s.actions if row["user"].lower() == user.lower()]
        return portfolio.build(rows, lambda row: self._s.marks.get(row["call_id"]), self._now())

    async def adopt(self, req: AdoptData) -> AdoptResponse:
        s = self._s
        taken = {grave.label for grave in s.graves} | set(s.bots)
        if req.label in taken:
            raise ApiError(409, "label_taken", f"The name {req.label} is already in use.")
        owned = sum(
            1 for bot in s.bots.values() if bot.owner and bot.owner.lower() == req.user.lower()
        )
        if owned >= self._max_bots_per_user:
            raise ApiError(
                409, "bot_limit", f"A wallet can adopt at most {self._max_bots_per_user} bot(s)."
            )
        if req.limits.max_bet_usd > req.limits.bankroll_usd:
            raise ApiError(422, "invalid_request", "The max bet cannot exceed the bankroll.")
        if req.persona in self._retired:
            raise ApiError(
                422, "invalid_request",
                f"The {req.persona} personality is retired and cannot be adopted.",
            )  # fmt: skip
        if req.assets is not None and (
            set(req.assets) - set(MOCK_ASSETS) or len(set(req.assets)) != len(req.assets)
        ):
            raise ApiError(
                422, "invalid_request",
                f"Choose each asset once from what {req.venue} lists: {', '.join(MOCK_ASSETS)}.",
            )  # fmt: skip
        now = self._now()
        bot = Bot(
            label=req.label,
            name=f"{req.label}.{self._project}",
            display_name=req.display_name or req.label.replace("-", " ").title(),
            persona=req.persona,
            venue=req.venue,
            address=_mock_address(req.label),
            index=s.next_index,
            owner=req.user,
            linked=False,
            limits=req.limits,
            status="alive",
            mood="calm",
            position=None,
            pnl=Pnl(realized_usd=0, unrealized_usd=0, total_usd=0, return_pct=0),
            score=None,
            rank=None,
            is_king=False,
            last_call_id=None,
            born_at=now,
            updated_at=now,
            voice=req.voice,
            assets=req.assets,
        )
        s.next_index += 1
        s.bots[bot.label] = bot
        s.stats[bot.label] = _Stats()
        self._rank()
        return AdoptResponse(bot=bot)

    async def retire(self, label: str, req: RetireData) -> RetireResponse:
        s = self._s
        bot = self._bot(label)
        if bot.owner is None or bot.owner.lower() != req.user.lower():
            raise ApiError(403, "not_owner", f"Only the owner of {label} can retire it.")
        grave = Grave(
            label=label,
            name=f"{label}.graveyard.{self._project}",
            display_name=bot.display_name,
            persona=bot.persona,
            venue=bot.venue,
            born_at=bot.born_at,
            died_at=self._now(),
            final_score=bot.score,
            final_return_pct=bot.pnl.return_pct,
            epitaph="Retired by its owner. +0.0% in the final week over 0 closed trades.",
            successor=None,
        )
        del s.bots[label]
        s.stats.pop(label, None)
        s.graves.insert(0, grave)
        self._rank()
        return RetireResponse(grave=grave, orders_closed=0, orders_failed=0)

    async def options(self) -> OptionsResponse:
        return OptionsResponse(
            personas=[
                PersonaOption(key=persona.key, name=persona.name, summary=persona.summary)
                for persona in PERSONAS.values()
                if persona.key not in self._retired
            ],
            venues=[
                VenueOption(venue=venue, assets=list(MOCK_ASSETS))
                for venue in ("derive", "binance")
            ],
            limits=OptionLimits(
                max_bots_per_user=self._max_bots_per_user,
                display_name_max=models.DISPLAY_NAME_MAX,
                voice_max=models.VOICE_MAX,
                assets_max=models.ASSETS_MAX,
            ),
        )

    def _owned_bot(self, label: str, user: str, venue: str) -> Bot:
        bot = self._bot(label)
        if bot.owner is None or bot.owner.lower() != user.lower():
            raise ApiError(403, "not_owner", f"Only the owner of {label} can link a venue to it.")
        if bot.venue != venue:
            raise ApiError(409, "venue_mismatch", f"{label} trades on {bot.venue}, not {venue}.")
        return bot

    async def link_derive(self, req: LinkDeriveData) -> VenueLink:
        bot = self._owned_bot(req.bot, req.user, "derive")
        bot.linked = True
        bot.updated_at = self._now()
        return VenueLink(
            user=req.user,
            bot=bot.label,
            venue="derive",
            status="linked",
            session_key=bot.address,
            can_trade=True,
            can_withdraw=False,
            message="Mock: session key accepted. The bot can trade and cannot withdraw.",
        )

    async def link_binance(self, req: LinkBinanceData) -> VenueLink:
        # The mock never stores or logs the key and secret.
        bot = self._owned_bot(req.bot, req.user, "binance")
        bot.linked = True
        bot.updated_at = self._now()
        return VenueLink(
            user=req.user,
            bot=bot.label,
            venue="binance",
            status="linked",
            session_key=None,
            can_trade=True,
            can_withdraw=False,
            message="Mock: API key accepted. Trading is on and withdrawals are off.",
        )

    async def act_on_call(
        self, call_id: str, action: Action, req: CallActionData
    ) -> CallActionResponse:
        s = self._s
        call = self._call(call_id)
        action_id = f"act_{s.next_action:04d}"
        s.next_action += 1

        own = next(
            (b for b in s.bots.values() if b.owner and b.owner.lower() == req.user.lower()), None
        )

        def record(status: str, **fields) -> None:
            blank = dict.fromkeys(
                ("reason", "venue", "market", "instrument", "side", "size", "price",
                 "notional_usd", "leverage", "closed_at", "close_price", "close_error")
            )  # fmt: skip
            s.actions.insert(
                0,
                blank
                | {"id": action_id, "call_id": call.id, "action": action, "user": req.user}
                | {"status": status, "created_at": int(self._now().timestamp())}
                | fields,
            )

        def rejected(reason: str) -> CallActionResponse:
            record("rejected", reason=reason, bot=own.label if own else None,
                   amount_usd=req.amount_usd)  # fmt: skip
            return CallActionResponse(
                id=action_id,
                call_id=call.id,
                action=action,
                user=req.user,
                status="rejected",
                reason=reason,
                order=None,
            )

        if call.status != "open":
            return rejected("This call is closed.")
        max_bet = own.limits.max_bet_usd if own and own.limits else DEFAULT_MAX_BET_USD
        amount = req.amount_usd if req.amount_usd is not None else max_bet
        if amount > max_bet:
            return rejected(f"Above your max bet of {max_bet:g} USD.")

        side: Side = (
            call.side if action == "follow" else ("short" if call.side == "long" else "long")
        )
        price = s.marks[call.id]
        notional = amount * call.leverage
        if action == "follow":
            call.follows += 1
        else:
            call.fades += 1
        record(
            "placed", bot=own.label if own else None, amount_usd=amount, venue=call.venue,
            market=call.market, instrument=call.instrument, side=side,
            size=round(notional / price, 6), price=price, notional_usd=round(notional, 2),
            leverage=call.leverage,
        )  # fmt: skip
        return CallActionResponse(
            id=action_id,
            call_id=call.id,
            action=action,
            user=req.user,
            status="placed",
            reason=None,
            order=Order(
                venue=call.venue,
                venue_order_id=f"mock-{action_id}",
                instrument=call.instrument,
                side=side,
                size=round(notional / price, 6),
                price=price,
                notional_usd=round(notional, 2),
                leverage=call.leverage,
                placed_at=self._now(),
            ),
        )

    async def post_den(self, req: DenPostData) -> DenPostResponse:
        bot = self._bot(req.to)
        now = self._now()
        message = DenMessage(
            id=self._next_message_id(),
            created_at=now,
            author=Author(kind="user", label=None, address=req.user),
            to=bot.label,
            call_id=None,
            kind="chat",
            stance=None,
            text=req.text,
        )
        reply = DenMessage(
            id=self._next_message_id(),
            created_at=now,
            author=Author(kind="bot", label=bot.label, address=None),
            to=None,
            call_id=None,
            kind="reply",
            stance=None,
            text=self._scripted(bot.persona, req.text),
        )
        self._s.den[:0] = [reply, message]
        return DenPostResponse(message=message, reply=reply)

    async def a2a_reply(
        self, label: str, text: str, sender: str | None, metadata: dict | None = None
    ) -> str:
        return self._scripted(self._bot(label).persona, text)
