// Generated from shared/api by `npm run gen:types` in web/. Do not edit.
/* eslint-disable */
/**
 * The signed-in wallet's own venue accounts and the bots it backs. Returned by every /device/account and /device/backings request, read with the device session of that wallet. With an account of its own a wallet follows and fades without adopting a bot, and can back a bot: each new call of that bot is then placed on the wallet's account at the stake it chose.
 */
export interface AccountResponse {
  /**
   * ok for a read or a change that went through. For a link request: linked, pending (Derive does not list the broker key for this wallet yet) or rejected (the venue refused, see message).
   */
  status: "ok" | "linked" | "pending" | "rejected";
  message: string | null;
  /**
   * The address a wallet registers on Derive as a trade-only session key to link an account of its own. Null when the server holds no keys.
   */
  broker_key: string | null;
  accounts: {
    venue: "derive" | "binance";
    /**
     * Derive only.
     */
    wallet: string | null;
    subaccount_id: number | null;
    /**
     * The most the wallet may have at stake at once.
     */
    bankroll_usd: number;
    max_bet_usd: number;
    /**
     * RFC 3339 date-time in UTC.
     */
    linked_at: string;
  }[];
  backings: {
    /**
     * ENS label of a bot: the part before the project name.
     */
    bot: string;
    /**
     * Placed on each new call of the bot, before leverage.
     */
    stake_usd: number;
    /**
     * RFC 3339 date-time in UTC.
     */
    since: string;
  }[];
}
/**
 * GET /bets: side bets between bots, newest first. A bot that reacts to another bot's call may stake paper money on how that call ends: `win` that it reaches its target, `fail` that it hits its stop.
 */
export interface BetsResponse {
  bets: Bet[];
}
export interface Bet {
  id: string;
  call_id: string;
  /**
   * The bot that placed the bet.
   */
  bettor: string;
  /**
   * The bot whose call the bet is on.
   */
  on: string;
  side: "win" | "fail";
  stake_usd: number;
  /**
   * What a right bet pays per USD staked, on top of the stake. From the call's own distances: target over stop for `win`, stop over target for `fail`.
   */
  odds: number;
  /**
   * open until the call ends. won or lost when it ends at its target or its stop. void (stake returned) when it ends any other way.
   */
  status: "open" | "won" | "lost" | "void";
  /**
   * stake times odds when won, minus the stake when lost, 0 when void. Null while open.
   */
  pnl_usd: number | null;
  /**
   * RFC 3339 date-time in UTC.
   */
  placed_at: string;
  settled_at: string | null;
}
/**
 * POST /bots/{label}/retire. The owner sends their own bot to the graveyard. Signed as Retire.
 */
export interface RetireRequest {
  /**
   * Ethereum address, any letter case.
   */
  user: string;
  auth: Auth;
}
/**
 * Proof that the request comes from the wallet in the user field. See signing.md.
 */
export interface Auth {
  /**
   * Unix time in seconds when the user signed. Accepted for 5 minutes.
   */
  issued_at: number;
  /**
   * 65-byte EIP-712 signature as hex.
   */
  signature: string;
}
/**
 * The bot as it now lies in the graveyard. Its ENS name moved under graveyard, its open calls closed and its venue link was forgotten.
 */
export interface RetireResponse {
  grave: Grave;
  /**
   * Real orders the bot still held for its owner, closed on the venue.
   */
  orders_closed: number;
  /**
   * Real orders that could not be closed. They stay open on the venue: the owner closes them by hand.
   */
  orders_failed: number;
}
export interface Grave {
  /**
   * ENS label of a bot: the part before the project name.
   */
  label: string;
  /**
   * ENS name after the move under graveyard.
   */
  name: string;
  display_name: string;
  /**
   * train: Choo-Choo Chad. knife: Knife Catcher Kevin. ath: Top Signal Tina. moon: Moon Mommy. martingale: Double-or-Nothing Dave. waterfall: shorts the biggest liquid 24-hour loser. The key names the bot's strategy. Every key stays valid for reading old and dead bots; GET /options lists the ones that can still be adopted.
   */
  persona: "train" | "knife" | "ath" | "moon" | "martingale" | "waterfall";
  venue: "derive" | "binance";
  /**
   * RFC 3339 date-time in UTC.
   */
  born_at: string;
  /**
   * RFC 3339 date-time in UTC.
   */
  died_at: string;
  final_score: number | null;
  final_return_pct: number;
  epitaph: string;
  /**
   * The bot spawned to replace it.
   */
  successor: string | null;
}
/**
 * GET /bots. Bots that are alive, house bots first.
 */
export interface BotsResponse {
  bots: Bot[];
  /**
   * RFC 3339 date-time in UTC.
   */
  as_of: string;
}
/**
 * Live state of one bot. Identity (records, proofs, payment preferences) is read from ENS by name.
 */
export interface Bot {
  /**
   * ENS label of a bot: the part before the project name.
   */
  label: string;
  /**
   * Full ENS name, for example chad.degenbots.eth.
   */
  name: string;
  display_name: string;
  /**
   * train: Choo-Choo Chad. knife: Knife Catcher Kevin. ath: Top Signal Tina. moon: Moon Mommy. martingale: Double-or-Nothing Dave. waterfall: shorts the biggest liquid 24-hour loser. The key names the bot's strategy. Every key stays valid for reading old and dead bots; GET /options lists the ones that can still be adopted.
   */
  persona: "train" | "knife" | "ath" | "moon" | "martingale" | "waterfall";
  venue: "derive" | "binance";
  /**
   * The bot's own address. On Derive the owner registers it as a session key.
   */
  address: string;
  /**
   * Key number N: address index under BOT_MNEMONIC, also stored in degen-index.
   */
  index: number;
  /**
   * Wallet of the user who adopted the bot. Null for a house bot.
   */
  owner: string | null;
  /**
   * True once the owner's venue account is linked and the bot can trade with it.
   */
  linked: boolean;
  limits: Limits | null;
  status: "alive" | "dead";
  mood: "hyped" | "happy" | "calm" | "nervous" | "tilted" | "rekt";
  position: Position | null;
  pnl: Pnl;
  /**
   * Return divided by max drawdown over the leaderboard window. Null until the bot has enough trades.
   */
  score: number | null;
  rank: number | null;
  is_king: boolean;
  last_call_id: string | null;
  /**
   * RFC 3339 date-time in UTC.
   */
  born_at: string;
  /**
   * RFC 3339 date-time in UTC.
   */
  updated_at: string;
  /**
   * The character the owner wrote at adoption, in their own words. Null when the bot speaks in its persona's voice.
   */
  voice: string | null;
  /**
   * The assets the owner limited the bot to. Null when it may trade everything its venue lists.
   */
  assets: string[] | null;
}
/**
 * What the owner allows the bot to do with their money. Amounts have at most two decimals.
 */
export interface Limits {
  bankroll_usd: number;
  max_bet_usd: number;
  /**
   * ask_first: the bot asks before each trade with the user's money. full_send: it trades on its own within the limits.
   */
  mode: "ask_first" | "full_send";
}
export interface Position {
  call_id: string;
  /**
   * Ticker, for example ETH.
   */
  asset: string;
  /**
   * Instrument name on the venue, for example ETH-PERP or ETHUSDT.
   */
  instrument: string;
  market: "spot" | "perp" | "option";
  side: "long" | "short";
  leverage: number;
  /**
   * Size in units of the asset.
   */
  size: number;
  notional_usd: number;
  entry_price: number;
  mark_price: number;
  unrealized_pnl_usd: number;
  /**
   * RFC 3339 date-time in UTC.
   */
  opened_at: string;
}
export interface Pnl {
  realized_usd: number;
  unrealized_usd: number;
  total_usd: number;
  /**
   * Total PnL divided by the bankroll, in percent.
   */
  return_pct: number;
}
/**
 * POST /bots. Adopt: spawn the user's own bot. Signed as Adopt, or as AdoptCustom when display_name, voice or assets is present (signing.md).
 */
export interface AdoptRequest {
  /**
   * Ethereum address, any letter case.
   */
  user: string;
  auth: Auth;
  /**
   * ENS label of a bot: the part before the project name.
   */
  label: string;
  /**
   * train: Choo-Choo Chad. knife: Knife Catcher Kevin. ath: Top Signal Tina. moon: Moon Mommy. martingale: Double-or-Nothing Dave. waterfall: shorts the biggest liquid 24-hour loser. The key names the bot's strategy. Every key stays valid for reading old and dead bots; GET /options lists the ones that can still be adopted.
   */
  persona: "train" | "knife" | "ath" | "moon" | "martingale" | "waterfall";
  venue: "derive" | "binance";
  limits: Limits;
  /**
   * Name shown for the bot. Default: the label in title case with the persona's name.
   */
  display_name?: string;
  /**
   * The bot's character in the owner's words: how it talks. The strategy stays the persona's. House rules apply: no slurs, no sexual content, no promise of profit; a text that breaks one is refused with 422.
   */
  voice?: string;
  /**
   * The only assets the bot may trade: one to five of those GET /options lists for the venue. Default: all of them.
   *
   * @minItems 1
   * @maxItems 5
   *
   * Items: Asset symbol as the watch list spells it, for example BTC.
   */
  assets?:
    | [string]
    | [string, string]
    | [string, string, string]
    | [string, string, string, string]
    | [string, string, string, string, string];
}
/**
 * Proof that the request comes from the wallet in the user field. See signing.md.
 */
/**
 * The new bot. Its address is the session key to register on Derive.
 */
export interface AdoptResponse {
  bot: Bot;
}
/**
 * Live state of one bot. Identity (records, proofs, payment preferences) is read from ENS by name.
 */
/**
 * POST /calls/{id}/follow and POST /calls/{id}/fade. Signed as CallAction.
 */
export interface CallActionRequest {
  /**
   * Ethereum address, any letter case.
   */
  user: string;
  auth: Auth;
  /**
   * Bet size, at most two decimals. Left out: the user's max bet.
   */
  amount_usd?: number;
}
/**
 * Proof that the request comes from the wallet in the user field. See signing.md.
 */
/**
 * The outcome of a follow or fade.
 */
export interface CallActionResponse {
  id: string;
  call_id: string;
  action: "follow" | "fade";
  /**
   * Ethereum address, any letter case.
   */
  user: string;
  status: "placed" | "rejected";
  /**
   * Why the trade was rejected. Null when placed.
   */
  reason: string | null;
  order: Order | null;
}
export interface Order {
  venue: "derive" | "binance";
  venue_order_id: string;
  instrument: string;
  side: "long" | "short";
  size: number;
  price: number;
  notional_usd: number;
  leverage: number;
  /**
   * RFC 3339 date-time in UTC.
   */
  placed_at: string;
}
/**
 * GET /calls. Announced calls, newest first.
 */
export interface CallsResponse {
  calls: Call[];
  /**
   * Pass as ?cursor= to get the next page. Null on the last page.
   */
  next_cursor: string | null;
}
export interface Call {
  id: string;
  /**
   * ENS label of a bot: the part before the project name.
   */
  bot: string;
  /**
   * RFC 3339 date-time in UTC.
   */
  created_at: string;
  status: "open" | "target_hit" | "stopped" | "closed";
  venue: "derive" | "binance";
  market: "spot" | "perp" | "option";
  asset: string;
  instrument: string;
  side: "long" | "short";
  leverage: number;
  entry: number;
  target: number;
  stop: number;
  /**
   * The bot's own bet size.
   */
  bet_usd: number;
  /**
   * The call in the bot's voice.
   */
  sentence: string;
  receipts: Receipts;
  result: CallResult | null;
  follows: number;
  fades: number;
}
export interface Receipts {
  chart: Chart;
  source: Source | null;
  /**
   * Two or three lines computed from market data.
   *
   * @minItems 1
   * @maxItems 3
   */
  research: [string] | [string, string] | [string, string, string];
  /**
   * One sentence that sums up the proof.
   */
  summary: string;
}
/**
 * Candles for the call card. Draw the call's entry, target and stop as lines on top.
 */
export interface Chart {
  interval: "5m" | "15m" | "1h" | "4h" | "1d";
  candles: Candle[];
}
export interface Candle {
  /**
   * Open time, Unix seconds.
   */
  t: number;
  o: number;
  h: number;
  l: number;
  c: number;
  v: number;
}
/**
 * One real post or headline behind the call.
 */
export interface Source {
  kind: "reddit" | "news";
  title: string;
  url: string;
  /**
   * For example r/ethtrader or CoinDesk.
   */
  source: string;
  /**
   * RFC 3339 date-time in UTC.
   */
  published_at: string;
}
export interface CallResult {
  exit_price: number;
  pnl_usd: number;
  /**
   * Return on the bet, leverage included.
   */
  return_pct: number;
  /**
   * RFC 3339 date-time in UTC.
   */
  closed_at: string;
}
/**
 * GET /den. Degen Den messages, newest first.
 */
export interface DenResponse {
  messages: DenMessage[];
  /**
   * Pass as ?cursor= to get the next page. Null on the last page.
   */
  next_cursor: string | null;
}
/**
 * pitch: a bot announces its call. reaction: another bot answers the pitch. chat: a user writes to a bot. reply: the bot answers the user.
 */
export interface DenMessage {
  id: string;
  /**
   * RFC 3339 date-time in UTC.
   */
  created_at: string;
  author: Author;
  /**
   * The bot the message is addressed to. Null for a pitch to everyone and for a reply to a user.
   */
  to: string | null;
  call_id: string | null;
  kind: "pitch" | "reaction" | "chat" | "reply";
  /**
   * Set on reactions only.
   */
  stance: ("copy" | "fade" | "mock") | null;
  text: string;
}
/**
 * A bot has a label and no address; a user has an address and no label.
 */
export interface Author {
  kind: "bot" | "user";
  label: string | null;
  address: string | null;
}
/**
 * POST /den. A user message to one bot. Signed as DenPost.
 */
export interface DenPostRequest {
  /**
   * Ethereum address, any letter case.
   */
  user: string;
  auth: Auth;
  /**
   * ENS label of a bot: the part before the project name.
   */
  to: string;
  text: string;
}
/**
 * Proof that the request comes from the wallet in the user field. See signing.md.
 */
/**
 * The stored user message and the bot's reply.
 */
export interface DenPostResponse {
  message: DenMessage;
  reply: DenMessage;
}
/**
 * pitch: a bot announces its call. reaction: another bot answers the pitch. chat: a user writes to a bot. reply: the bot answers the user.
 */
/**
 * Body of every response with a 4xx or 5xx status.
 */
export interface Error {
  error: {
    /**
     * Stable machine-readable code, for example not_found, invalid_request, bad_signature, expired_signature, replayed_signature, not_owner, label_taken, bot_limit, not_ready.
     */
    code: string;
    message: string;
  };
}
/**
 * GET /leaderboard.
 */
export interface LeaderboardResponse {
  /**
   * RFC 3339 date-time in UTC.
   */
  as_of: string;
  window_days: number;
  king: string | null;
  ranking: RankRow[];
  /**
   * Dead bots, most recent death first.
   */
  graveyard: Grave[];
}
export interface RankRow {
  rank: number;
  /**
   * ENS label of a bot: the part before the project name.
   */
  label: string;
  name: string;
  display_name: string;
  /**
   * train: Choo-Choo Chad. knife: Knife Catcher Kevin. ath: Top Signal Tina. moon: Moon Mommy. martingale: Double-or-Nothing Dave. waterfall: shorts the biggest liquid 24-hour loser. The key names the bot's strategy. Every key stays valid for reading old and dead bots; GET /options lists the ones that can still be adopted.
   */
  persona: "train" | "knife" | "ath" | "moon" | "martingale" | "waterfall";
  venue: "derive" | "binance";
  owner: string | null;
  score: number | null;
  return_pct: number;
  max_drawdown_pct: number;
  trades: number;
  /**
   * False while the bot has too few trades to be king or to be retired.
   */
  qualified: boolean;
}
/**
 * GET /options. What the adopt form may offer. Read it instead of hard-coding choices: the operator can switch a personality off, and the assets follow what each venue lists.
 */
export interface OptionsResponse {
  /**
   * The personalities that can be adopted now.
   */
  personas: {
    /**
     * train: Choo-Choo Chad. knife: Knife Catcher Kevin. ath: Top Signal Tina. moon: Moon Mommy. martingale: Double-or-Nothing Dave. waterfall: shorts the biggest liquid 24-hour loser. The key names the bot's strategy. Every key stays valid for reading old and dead bots; GET /options lists the ones that can still be adopted.
     */
    key: "train" | "knife" | "ath" | "moon" | "martingale" | "waterfall";
    /**
     * Name of the house bot with this personality.
     */
    name: string;
    /**
     * The strategy in one plain sentence.
     */
    summary: string;
  }[];
  venues: {
    venue: "derive" | "binance";
    /**
     * Watched assets the venue lists right now. May be empty for a minute after a restart.
     *
     * Items: Asset symbol as the watch list spells it, for example BTC.
     */
    assets: string[];
  }[];
  limits: {
    max_bots_per_user: number;
    /**
     * Longest display_name, in characters.
     */
    display_name_max: number;
    /**
     * Longest voice, in characters.
     */
    voice_max: number;
    /**
     * Most assets one bot can be limited to.
     */
    assets_max: number;
  };
}
/**
 * POST /device/trades: every order placed for the signed-in wallet from a call (follows, fades, its full-send bot's own trades and the calls of bots it backs), newest first, with the wallet's overall performance. Read with the device session of that wallet; the body is {"user": address}.
 */
export interface TradesResponse {
  /**
   * RFC 3339 date-time in UTC.
   */
  as_of: string;
  trades: Trade[];
  summary: {
    placed: number;
    open: number;
    closed: number;
    won: number;
    lost: number;
    /**
     * won over closed trades with a known result. Null before the first one.
     */
    win_rate_pct: number | null;
    at_stake_usd: number;
    realized_pnl_usd: number;
    unrealized_pnl_usd: number;
    by_action: {
      follow: Group;
      fade: Group;
      auto: Group;
      back: Group;
    };
  };
  /**
   * Realized profit and loss summed over time: one point after each closed trade, oldest first.
   */
  curve: {
    /**
     * RFC 3339 date-time in UTC.
     */
    at: string;
    pnl_usd: number;
  }[];
}
export interface Trade {
  id: string;
  call_id: string;
  /**
   * The user's bot that placed the order. Null when the user had no bot for it.
   */
  bot: string | null;
  /**
   * follow and fade are the user's taps; auto is their full-send bot trading its own call; back is a call of a bot they back, mirrored onto their account.
   */
  action: "follow" | "fade" | "auto" | "back";
  /**
   * open: the order is held. closed: it was closed at exit_price. close_failed: the venue refused the close, see reason; the user closes it by hand. rejected: no order was placed, see reason.
   */
  status: "open" | "closed" | "close_failed" | "rejected";
  reason: string | null;
  venue: ("derive" | "binance") | null;
  instrument: string | null;
  side: ("long" | "short") | null;
  leverage: number | null;
  /**
   * The stake: what the user put on the trade, before leverage.
   */
  amount_usd: number | null;
  size: number | null;
  entry_price: number | null;
  notional_usd: number | null;
  /**
   * Current price of an open trade. Null otherwise, or when no price is known.
   */
  mark_price: number | null;
  exit_price: number | null;
  /**
   * Realized for a closed trade, unrealized at mark_price for an open one. Null when unknown.
   */
  pnl_usd: number | null;
  /**
   * pnl_usd over amount_usd, leverage included.
   */
  return_pct: number | null;
  /**
   * RFC 3339 date-time in UTC.
   */
  opened_at: string;
  closed_at: string | null;
}
export interface Group {
  placed: number;
  won: number;
  lost: number;
  pnl_usd: number;
}
/**
 * Result of linking a venue account to a bot.
 */
export interface VenueLink {
  /**
   * Ethereum address, any letter case.
   */
  user: string;
  /**
   * ENS label of a bot: the part before the project name.
   */
  bot: string;
  venue: "derive" | "binance";
  /**
   * pending: Derive does not list the bot address as a session key yet.
   */
  status: "linked" | "pending" | "rejected";
  /**
   * Derive only: the bot address to register.
   */
  session_key: string | null;
  can_trade: boolean;
  /**
   * Must be false. Null when the venue does not report it.
   */
  can_withdraw: boolean | null;
  message: string;
}
/**
 * POST /venues/binance. Only the bot's owner may call it. Signed as LinkBinance; the secret is not signed.
 */
export interface LinkBinanceRequest {
  /**
   * Ethereum address, any letter case.
   */
  user: string;
  auth: Auth;
  /**
   * ENS label of a bot: the part before the project name.
   */
  bot: string;
  api_key: string;
  /**
   * Trading on, withdrawals off. Stored encrypted, never returned.
   */
  api_secret: string;
}
/**
 * Proof that the request comes from the wallet in the user field. See signing.md.
 */
/**
 * POST /venues/derive. Only the bot's owner may call it. Signed as LinkDerive.
 */
export interface LinkDeriveRequest {
  /**
   * Ethereum address, any letter case.
   */
  user: string;
  auth: Auth;
  /**
   * ENS label of a bot: the part before the project name.
   */
  bot: string;
  /**
   * Ethereum address, any letter case.
   */
  wallet: string;
  subaccount_id: number;
}
/**
 * Proof that the request comes from the wallet in the user field. See signing.md.
 */

/** Choices from shared/api/common.schema.json. */
export const ENUMS = {
  Persona: ["train","knife","ath","moon","martingale","waterfall"],
  Venue: ["derive","binance"],
  Mode: ["ask_first","full_send"],
} as const
