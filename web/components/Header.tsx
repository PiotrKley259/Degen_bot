'use client'

import { ConnectButton } from '@rainbow-me/rainbowkit'
import Link from 'next/link'
import { usePathname } from 'next/navigation'

const NAV = [
  { href: '/', label: 'Home' },
  { href: '/degens', label: 'Meet the degens' },
  { href: '/graveyard', label: 'Graveyard' },
  { href: '/adopt', label: 'Adopt a degen' },
]

export function Header() {
  const path = usePathname()
  return (
    <header className="border-b border-line">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-6 gap-y-3 px-4 py-3">
        <Link href="/" className="text-lg font-bold tracking-tight">
          Degen<span className="text-accent">Bot</span>
        </Link>
        <nav aria-label="Main" className="flex flex-wrap gap-1 text-sm">
          {NAV.map((n) => {
            const active = n.href === '/' ? path === '/' : path.startsWith(n.href)
            return (
              <Link
                key={n.href}
                href={n.href}
                aria-current={active ? 'page' : undefined}
                className={`rounded-md px-3 py-1.5 ${active ? 'bg-panel-2 text-text' : 'text-muted hover:text-text'}`}
              >
                {n.label}
              </Link>
            )
          })}
        </nav>
        <div className="ml-auto">
          <ConnectButton chainStatus="icon" showBalance={false} accountStatus={{ smallScreen: 'avatar', largeScreen: 'address' }} />
        </div>
      </div>
    </header>
  )
}
