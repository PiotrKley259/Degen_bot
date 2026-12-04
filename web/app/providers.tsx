'use client'

import '@rainbow-me/rainbowkit/styles.css'
import { connectorsForWallets, lightTheme, getDefaultConfig, RainbowKitProvider } from '@rainbow-me/rainbowkit'
import { injectedWallet } from '@rainbow-me/rainbowkit/wallets'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { useState, type ReactNode } from 'react'
import { createConfig, http, WagmiProvider } from 'wagmi'
import { sepolia } from 'wagmi/chains'
import { WC_PROJECT_ID } from '@/lib/config'

function makeWagmiConfig() {
  // Wallet RPC reads go through our proxy so no key reaches the browser.
  const rpc = typeof window === 'undefined' ? undefined : `${window.location.origin}/api/rpc`
  const transports = { [sepolia.id]: http(rpc) }
  if (WC_PROJECT_ID) return getDefaultConfig({ appName: 'DegenBot', projectId: WC_PROJECT_ID, chains: [sepolia], transports, ssr: true })
  // Without a WalletConnect project id, offer the browser wallet (MetaMask and friends) only.
  const connectors = connectorsForWallets([{ groupName: 'Browser wallet', wallets: [injectedWallet] }], { appName: 'DegenBot', projectId: 'unused' })
  return createConfig({ connectors, chains: [sepolia], transports, ssr: true })
}

// The wallet button and its dialogs, in the site's ink and typeface.
const WALLET_THEME = lightTheme({ accentColor: '#0b1626', accentColorForeground: '#ffffff', borderRadius: 'large', fontStack: 'system' })
WALLET_THEME.fonts.body = "var(--font-barlow-condensed), 'Arial Narrow', ui-sans-serif, system-ui, sans-serif"

export function Providers({ children }: { children: ReactNode }) {
  const [wagmiConfig] = useState(makeWagmiConfig)
  const [queryClient] = useState(() => new QueryClient({ defaultOptions: { queries: { staleTime: 15_000, retry: 1, refetchOnWindowFocus: false } } }))
  return (
    <WagmiProvider config={wagmiConfig}>
      <QueryClientProvider client={queryClient}>
        <RainbowKitProvider theme={WALLET_THEME} initialChain={sepolia} locale="en-US">
          {children}
        </RainbowKitProvider>
      </QueryClientProvider>
    </WagmiProvider>
  )
}
