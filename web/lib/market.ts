// The market tape: real spot prices of the big crypto pairs, in US dollars, with their change
// over 24 hours. The server route app/api/market reads them from public market-data services
// that need no key; nothing here is made up, and when no service answers the tape says so.

export type Quote = { symbol: string; price: number; change: number }
export type MarketResponse = { quotes: Quote[]; source: 'binance' | 'coingecko'; at: string }

/** The coins on the tape: ticker symbol and the id CoinGecko knows it by. */
export const COINS: [symbol: string, coingecko: string][] = [
  ['BTC', 'bitcoin'],
  ['ETH', 'ethereum'],
  ['SOL', 'solana'],
  ['BNB', 'binancecoin'],
  ['XRP', 'ripple'],
  ['DOGE', 'dogecoin'],
  ['ADA', 'cardano'],
  ['AVAX', 'avalanche-2'],
  ['LINK', 'chainlink'],
  ['LTC', 'litecoin'],
  ['DOT', 'polkadot'],
  ['UNI', 'uniswap'],
  ['AAVE', 'aave'],
  ['ARB', 'arbitrum'],
  ['OP', 'optimism'],
  ['ENS', 'ethereum-name-service'],
]

const num = (v: unknown): number | null => {
  const n = typeof v === 'string' ? Number(v) : typeof v === 'number' ? v : NaN
  return Number.isFinite(n) ? n : null
}

/** Binance public market data, 24 hour ticker: [{ symbol: 'BTCUSDT', lastPrice, priceChangePercent }]. */
export const binanceUrl = () => `https://data-api.binance.vision/api/v3/ticker/24hr?symbols=${encodeURIComponent(JSON.stringify(COINS.map(([s]) => `${s}USDT`)))}`
export function fromBinance(json: unknown): Quote[] {
  if (!Array.isArray(json)) return []
  const rows = new Map<string, { lastPrice?: unknown; priceChangePercent?: unknown }>()
  for (const r of json) if (r && typeof r === 'object' && typeof (r as { symbol?: unknown }).symbol === 'string') rows.set((r as { symbol: string }).symbol, r)
  return quotes((symbol) => {
    const r = rows.get(`${symbol}USDT`)
    return [num(r?.lastPrice), num(r?.priceChangePercent)]
  })
}

/** CoinGecko simple price: { bitcoin: { usd, usd_24h_change } }. */
export const coingeckoUrl = () => `https://api.coingecko.com/api/v3/simple/price?ids=${COINS.map(([, id]) => id).join(',')}&vs_currencies=usd&include_24hr_change=true`
export function fromCoinGecko(json: unknown): Quote[] {
  if (!json || typeof json !== 'object') return []
  const rows = json as Record<string, { usd?: unknown; usd_24h_change?: unknown } | undefined>
  const ids = new Map(COINS)
  return quotes((symbol) => {
    const r = rows[ids.get(symbol)!]
    return [num(r?.usd), num(r?.usd_24h_change)]
  })
}

/** One quote per coin that the service priced, in the tape's order. */
function quotes(read: (symbol: string) => [price: number | null, change: number | null]): Quote[] {
  const out: Quote[] = []
  for (const [symbol] of COINS) {
    const [price, change] = read(symbol)
    if (price !== null && price > 0 && change !== null) out.push({ symbol, price, change })
  }
  return out
}
