// Real crypto prices for the ticker tape of the hall. Public market data, no key: Binance's
// market-data host first, CoinGecko when it does not answer. The answer is cached for half a
// minute, so the hall's visitors together make two upstream calls a minute at most.
import { NextResponse } from 'next/server'
import { binanceUrl, coingeckoUrl, fromBinance, fromCoinGecko, type MarketResponse, type Quote } from '@/lib/market'

const SOURCES: { name: MarketResponse['source']; url: () => string; parse: (json: unknown) => Quote[] }[] = [
  { name: 'binance', url: binanceUrl, parse: fromBinance },
  { name: 'coingecko', url: coingeckoUrl, parse: fromCoinGecko },
]

export async function GET() {
  for (const source of SOURCES) {
    try {
      const res = await fetch(source.url(), { headers: { accept: 'application/json' }, next: { revalidate: 30 }, signal: AbortSignal.timeout(6000) })
      if (!res.ok) continue
      const quotes = source.parse(await res.json())
      if (quotes.length === 0) continue
      const body: MarketResponse = { quotes, source: source.name, at: new Date().toISOString() }
      return NextResponse.json(body, { headers: { 'cache-control': 'public, s-maxage=30, stale-while-revalidate=120' } })
    } catch {
      // try the next service
    }
  }
  return NextResponse.json({ error: { code: 'market_unavailable', message: 'No market data service answered.' } }, { status: 502, headers: { 'cache-control': 'no-store' } })
}
