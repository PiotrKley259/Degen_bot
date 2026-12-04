'use client'

// The exchange ticker tape under the header, on every page: the bots as tickers
// (their return) and the assets they are calling. Data from the backend only.
import { useMemo, useState } from 'react'
import { tickerItems } from '@/lib/floor'
import { useCalls, useLeaderboard } from '@/lib/hooks'

export function TickerStrip() {
  const board = useLeaderboard()
  const calls = useCalls({ status: 'open', limit: 100 })
  const items = useMemo(() => tickerItems(board.data?.ranking ?? [], calls.data?.calls ?? []), [board.data, calls.data])
  const [paused, setPaused] = useState(false)
  if (items.length === 0) return null
  const row = (hidden: boolean) => (
    <ul aria-hidden={hidden || undefined} className="ticker-track flex shrink-0 items-center gap-7 pr-7">
      {items.map((it) => {
        const up = (it.change ?? 0) >= 0
        return (
          <li key={it.symbol} className="flex items-baseline gap-2 whitespace-nowrap">
            <span className="text-[#e7e2d8]">{it.symbol}</span>
            <span className={it.change === null ? 'text-muted' : up ? 'text-gain' : 'text-loss'}>
              {it.change === null ? '' : up ? '▲ ' : '▼ '}
              {it.value}
            </span>
          </li>
        )
      })}
    </ul>
  )
  return (
    <div className="flex items-stretch border-t border-[#3a3024] bg-black/70">
      <section aria-label="Ticker" data-paused={paused || undefined} className="ticker relative flex min-w-0 flex-1 overflow-hidden py-1 font-led text-[17px] leading-none">
        {row(false)}
        {row(true)}
      </section>
      <button
        type="button"
        onClick={() => setPaused((p) => !p)}
        aria-pressed={paused}
        aria-label={paused ? 'Play the ticker' : 'Pause the ticker'}
        className="hit relative grid w-11 shrink-0 place-items-center border-l border-[#3a3024] text-muted hover:text-text"
      >
        <svg aria-hidden viewBox="0 0 16 16" className="size-3.5 fill-current">
          {paused ? <path d="M4 2.5v11l9-5.5z" /> : <path d="M4 2.5h3v11H4zM9 2.5h3v11H9z" />}
        </svg>
      </button>
    </div>
  )
}
