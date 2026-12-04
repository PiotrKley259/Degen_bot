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
    <header className="sticky top-0 z-[100] border-b-2 border-ink bg-bg/92 backdrop-blur-md">
      <div className="wrap mx-auto flex w-full max-w-7xl flex-wrap items-center gap-x-6 gap-y-1 px-5 py-2.5 sm:px-8">
        <Link href="/" className="display order-1 flex min-h-11 items-center gap-2.5 text-[1.65rem] [text-shadow:0.05em_0.05em_0_var(--color-accent-soft)]">
          <Mark />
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
                className={`flex min-h-11 items-center rounded-md px-2.5 font-semibold transition-colors sm:px-3 ${active ? 'text-text' : 'text-muted hover:text-text'}`}
              >
                <span className={active ? 'border-b-[3px] border-accent pb-0.5' : 'pb-0.5'}>{n.label}</span>
              </Link>
            )
          })}
          <Link
            href="/adopt"
            aria-current={path.startsWith('/adopt') ? 'page' : undefined}
            className="ml-auto flex min-h-11 items-center rounded-md px-2.5 font-bold text-text underline decoration-accent decoration-[3px] underline-offset-4 hover:decoration-ink sm:ml-1 sm:px-3"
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

/** The mark: a little broker's face in navy, with a blue copy a little off behind it. */
function Mark() {
  return (
    <svg aria-hidden viewBox="0 0 40 40" className="size-9 shrink-0 [text-shadow:none]">
      <g fill="none" strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.6">
        <g stroke="#0b4ea2" transform="translate(1.6 1.6)">
          <circle cx="19" cy="20" r="13" />
          <path d="M12 17 h5 M22 17 h5 M14 26 q5 4 10 0" />
        </g>
        <g stroke="#0b1626">
          <circle cx="19" cy="20" r="13" fill="#ffffff" />
          <path d="M12 17 h5 M22 17 h5 M14 26 q5 4 10 0 M19 7 l2 -4 M25 8 l4 -3 M13 8 l-3 -3" />
          <circle cx="14.5" cy="20" r="1.2" fill="#0b1626" />
          <circle cx="24.5" cy="20" r="1.2" fill="#0b1626" />
        </g>
      </g>
    </svg>
  )
}

