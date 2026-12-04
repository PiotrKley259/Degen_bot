'use client'

import { ConnectButton } from '@rainbow-me/rainbowkit'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { TickerStrip } from './TickerStrip'

const NAV = [
  { href: '/', label: 'Floor' },
  { href: '/degens', label: 'Degens' },
  { href: '/graveyard', label: 'Graveyard' },
]

export function Header() {
  const path = usePathname()
  return (
    <header className="sticky top-0 z-[100] border-b border-[#3a3024] bg-bg/80 backdrop-blur-md">
      <div className="wrap mx-auto flex w-full max-w-7xl flex-wrap items-center gap-x-6 gap-y-1 px-5 py-2.5 sm:px-8">
        <Link href="/" className="display order-1 flex min-h-11 items-center gap-2 text-xl">
          <span aria-hidden className="grid size-7 place-items-center rounded-md bg-accent font-mono text-sm font-semibold text-accent-ink">
            D
          </span>
          DegenBot
        </Link>
        <nav aria-label="Main" className="order-3 -mx-2 flex w-full items-center gap-0.5 text-sm sm:order-2 sm:mx-0 sm:w-auto">
          {NAV.map((n) => {
            const active = n.href === '/' ? path === '/' : path.startsWith(n.href)
            return (
              <Link
                key={n.href}
                href={n.href}
                aria-current={active ? 'page' : undefined}
                className={`flex min-h-11 items-center rounded-md px-2.5 transition-colors sm:px-3 ${active ? 'text-text' : 'text-muted hover:text-text'}`}
              >
                <span className={active ? 'border-b-2 border-accent pb-0.5' : 'pb-0.5'}>{n.label}</span>
              </Link>
            )
          })}
          <Link
            href="/adopt"
            aria-current={path.startsWith('/adopt') ? 'page' : undefined}
            className="ml-auto flex min-h-11 items-center rounded-md px-2.5 font-medium text-accent hover:text-accent-hover sm:ml-1 sm:px-3"
          >
            Adopt a degen
          </Link>
        </nav>
        <div className="order-2 ml-auto sm:order-3">
          <ConnectButton label="Connect wallet" chainStatus="icon" showBalance={false} accountStatus={{ smallScreen: 'avatar', largeScreen: 'address' }} />
        </div>
      </div>
      <TickerStrip />
    </header>
  )
}
