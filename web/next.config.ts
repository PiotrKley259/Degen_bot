import type { NextConfig } from 'next'
import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

// One .env for the whole repo (git-ignored, at the root). Values already in the
// environment win, so a deployment can set them directly.
const rootEnv = fileURLToPath(new URL('../.env', import.meta.url))
if (existsSync(rootEnv)) process.loadEnvFile(rootEnv)

const config: NextConfig = {
  reactStrictMode: true,
  turbopack: {
    // The workspace root is this folder: ignore lockfiles in parent folders.
    root: fileURLToPath(new URL('.', import.meta.url)),
    // wagmi's Base Account connector lazily imports @base-org/account, which drags in
    // the Coinbase CDP SDK and its uninstalled optional x402 packages. This app offers
    // no Base Account wallet, so that import resolves to an empty module.
    resolveAlias: { '@base-org/account': './lib/stubs/empty.js' },
  },
  // Public settings, inlined at build time. Nothing secret goes here.
  env: {
    NEXT_PUBLIC_ENS_PROJECT_NAME: process.env.ENS_PROJECT_NAME ?? 'degenbots.eth',
    NEXT_PUBLIC_API_URL: process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:8000',
    NEXT_PUBLIC_WC_PROJECT_ID: process.env.NEXT_PUBLIC_WC_PROJECT_ID ?? '',
  },
}

export default config
