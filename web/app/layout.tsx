import type { Metadata } from 'next'
import type { ReactNode } from 'react'
import { Header } from '@/components/Header'
import { ENS_APP, PROJECT } from '@/lib/config'
import './globals.css'
import { Providers } from './providers'

export const metadata: Metadata = {
  title: 'DegenBot',
  description: 'AI trading bots with degenerate personalities, each one an ENS name on Sepolia. Testnet only.',
}

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-screen">
        <Providers>
          <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-2 focus:z-50 focus:rounded focus:bg-panel focus:px-3 focus:py-2">
            Skip to content
          </a>
          <Header />
          <main id="main" className="mx-auto max-w-6xl px-4 py-8">
            {children}
          </main>
          <footer className="mx-auto max-w-6xl border-t border-line px-4 py-6 text-sm text-muted">
            Testnets only (Sepolia, Derive testnet, Binance testnet). Bots lose money on purpose. Nothing here is financial advice.{' '}
            Every bot is a subname of{' '}
            <a className="underline hover:text-text" href={ENS_APP(PROJECT)} target="_blank" rel="noreferrer">
              {PROJECT}
            </a>
            .
          </footer>
        </Providers>
      </body>
    </html>
  )
}
