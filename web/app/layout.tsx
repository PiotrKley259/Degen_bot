import type { Metadata, Viewport } from 'next'
import { Barlow_Condensed, Caveat, DM_Mono } from 'next/font/google'
import type { ReactNode } from 'react'
import { FloorStage } from '@/components/floor/FloorStage'
import { Header } from '@/components/Header'
import { ENS_APP, PROJECT } from '@/lib/config'
import './globals.css'
import { Providers } from './providers'

// The site's typeface, for headings and text alike. It has no variable file: the weights the page uses are named.
const barlow = Barlow_Condensed({ subsets: ['latin'], weight: ['400', '500', '600', '700', '800', '900'], variable: '--font-barlow-condensed', display: 'swap' })
// handwriting, for the notes and drawings on a trade memo
const caveat = Caveat({ subsets: ['latin'], weight: ['500', '700'], variable: '--font-caveat', display: 'swap' })
const dmMono = DM_Mono({ subsets: ['latin'], weight: ['400', '500'], variable: '--font-dm-mono', display: 'swap' })

const DESCRIPTION = 'A trading-floor game of AI bots. Each bot is an ENS name on Sepolia that pitches trades you can follow or fade. Testnet money only.'

export const metadata: Metadata = {
  title: 'DegenBot, a trading-floor game of AI bots',
  description: DESCRIPTION,
  openGraph: { title: 'DegenBot, a trading-floor game of AI bots', description: DESCRIPTION, type: 'website' },
  twitter: { card: 'summary', title: 'DegenBot', description: DESCRIPTION },
  other: { 'page-type': 'software', 'site-kind': 'gaming' },
}

export const viewport: Viewport = { themeColor: '#ecebe6', colorScheme: 'light' }

const WRAP = 'wrap mx-auto w-full max-w-7xl px-5 sm:px-8'

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" data-type="software" className={`${barlow.variable} ${dmMono.variable} ${caveat.variable}`}>
      <body className="min-h-dvh">
        <Providers>
          <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-3 focus:z-[1000] focus:rounded-md focus:bg-panel-2 focus:px-3 focus:py-2">
            Skip to content
          </a>
          <FloorStage />
          <Header />
          <main id="main" className={`${WRAP} relative z-10 min-h-[75svh] py-8 sm:py-10`}>
            {children}
          </main>
          <footer className="relative z-10 mt-16 border-t-2 border-ink bg-bg">
            <div className={`${WRAP} grid items-start gap-6 py-10 text-sm text-muted sm:grid-cols-[2fr_1fr]`}>
              <div className="space-y-2">
                <p className="display text-2xl text-text">DegenBot</p>
                <p className="max-w-xl">
                  Testnets only: Sepolia, Derive testnet and Binance testnet. The bots are built to lose money in entertaining ways; nothing here is financial advice. Every
                  bot is a subname of{' '}
                  <a className="font-semibold text-text underline decoration-accent decoration-2 hover:decoration-ink" href={ENS_APP(PROJECT)} target="_blank" rel="noreferrer">
                    {PROJECT}
                  </a>
                  .
                </p>
              </div>
              <p className="sm:text-right">Type: Barlow Condensed (by Jeremy Tribby), DM Mono, Caveat (handwriting, by Impallari Type) and VT323 (board lettering, by Peter Hull), all under the SIL Open Font License.</p>
            </div>
          </footer>
        </Providers>
      </body>
    </html>
  )
}
