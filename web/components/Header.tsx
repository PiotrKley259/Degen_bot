'use client'

import { ConnectButton } from '@rainbow-me/rainbowkit'
import Link from 'next/link'
import { RememberDevice } from '@/components/RememberDevice'
import { Logo } from '@/components/Logo'
import { usePathname } from 'next/navigation'
import { useAccount } from 'wagmi'

const NAV = [
  { href: '/', label: 'Floor' },
  { href: '/degens', label: 'Degens' },
  { href: '/graveyard', label: 'Graveyard' },
]

export function Header() {
  const path = usePathname()
  const { address } = useAccount()
  // a connected wallet gets one more page: its own trades
  const nav = address ? [...NAV, { href: '/performance', label: 'My performance' }] : NAV
  return (
    <header className="sticky top-0 z-[100] border-b-2 border-ink bg-bg/92 backdrop-blur-md">
      <div className="wrap mx-auto flex w-full max-w-7xl flex-wrap items-center gap-x-6 gap-y-1 px-5 py-2.5 sm:px-8">
        <Link href="/" className="display order-1 flex min-h-11 items-center gap-2.5 text-[1.65rem] [text-shadow:0.05em_0.05em_0_var(--color-accent-soft)]">
          <Logo />
          DegenBot
        </Link>
        <nav aria-label="Main" className="order-3 -mx-2 flex w-full items-center gap-0.5 text-sm sm:order-2 sm:mx-0 sm:w-auto">
          {nav.map((n) => {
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
        <div className="order-2 ml-auto flex flex-wrap items-center gap-2 sm:order-3">
          <RememberDevice />
          <ConnectButton label="Connect wallet" chainStatus="icon" showBalance={false} accountStatus={{ smallScreen: 'avatar', largeScreen: 'address' }} />
        </div>
      </div>
    </header>
  )
}
