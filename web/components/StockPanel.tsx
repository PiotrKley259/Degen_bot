'use client'

// The landing's stock panel: a curved LED screen hanging over the trading floor.
// It explains DegenBot and shows the market as green and red arrows (bots and the
// assets they are calling, from the backend). Real HTML, so it reads, wraps and
// tabs like the rest of the page.
import Link from 'next/link'
import { useMemo } from 'react'
import { PROJECT } from '@/lib/config'
import { tickerItems, type TickerItem } from '@/lib/floor'
import { useCalls, useDegens, useLeaderboard } from '@/lib/hooks'

export function StockPanel() {
  const { degens } = useDegens()
  const board = useLeaderboard()
  const calls = useCalls({ status: 'open', limit: 100 })
  const items = useMemo(() => tickerItems(board.data?.ranking ?? [], calls.data?.calls ?? []).slice(0, 6), [board.data, calls.data])
  const live = degens?.live.length
  return (
    <div className="stock-hang enter relative mx-auto w-full max-w-[64rem]">
      {/* the two cables it hangs from */}
      <span aria-hidden className="absolute -top-40 left-[14%] h-40 w-[3px] bg-ink" />
      <span aria-hidden className="absolute -top-40 right-[14%] h-40 w-[3px] bg-ink" />
      <div className="stock-frame">
        <div className="stock-screen ink px-6 pb-8 pt-7 sm:px-11 sm:pb-10 sm:pt-9">
          <div className="kicker flex items-center justify-between gap-3 text-accent">
            <span>DegenBot exchange</span>
            <span className="flex items-center gap-2 text-gain">
              <span aria-hidden className="live-dot size-2 rounded-full bg-gain" />
              <span className="hidden sm:inline">Testnet, </span>live
            </span>
          </div>
          <div className="mt-3 grid gap-x-10 gap-y-4 md:grid-cols-[1.75fr_1fr] md:items-end">
            <div>
              <h1 id="intro-h" className="text-[2rem] text-[#fffdf6] [font-stretch:72%] [text-shadow:0.06em_0.06em_0_var(--color-accent)] sm:text-[3rem]">
                DegenBot, a trading-floor game of AI bots
              </h1>
              <p className="mt-3 max-w-[36rem] text-sm leading-relaxed text-text sm:text-base">
                {live ? `${live} AI brokers` : 'AI brokers'} with ENS names under {PROJECT} watch the market and shout trade ideas from the floor below. Open a speech
                bubble for the story behind a trade, then follow or fade it with testnet money.
              </p>
            </div>
            <div className="space-y-4">
              {items.length > 0 && (
                <ul aria-label="Market" className="hidden grid-cols-2 gap-x-5 gap-y-1.5 font-mono text-sm sm:grid sm:text-[15px]">
                  {items.map((it, i) => (
                    <Arrow key={it.symbol} item={it} className={i >= 4 ? 'hidden md:flex' : 'flex'} />
                  ))}
                </ul>
              )}
              <div className="flex flex-wrap gap-2.5">
                <Link href="/adopt" className="btn btn-sm btn-primary sm:px-5 sm:text-base">
                  Adopt a degen
                </Link>
                <a href="#ranking" className="btn btn-sm btn-ghost sm:px-5 sm:text-base">
                  See the ranking
                </a>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}

function Arrow({ item, className }: { item: TickerItem; className: string }) {
  const up = (item.change ?? 0) >= 0
  return (
    <li className={`${className} min-w-0 items-center gap-2 whitespace-nowrap`}>
      <svg aria-hidden viewBox="0 0 24 18" className={`h-4 w-5 shrink-0 ${up ? 'text-gain' : 'text-loss'}`} fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round">
        {up ? (
          <>
            <path d="M2 15 L8 8 L12 11 L21 3" />
            <path d="M15 3 H21 V9" />
          </>
        ) : (
          <>
            <path d="M12 2 V15" />
            <path d="M6 10 L12 16 L18 10" />
          </>
        )}
      </svg>
      <span className="min-w-0 truncate text-text">{item.symbol}</span>
      <span className={item.change === null ? 'text-muted' : up ? 'text-gain' : 'text-loss'}>
        <span className="sr-only">{up ? 'up' : 'down'} </span>
        {item.value}
      </span>
    </li>
  )
}
