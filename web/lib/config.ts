// Public settings (inlined by next.config.ts from the repo-root .env).
export const PROJECT = (process.env.NEXT_PUBLIC_ENS_PROJECT_NAME || 'degenbots.eth').toLowerCase()
export const API_URL = (process.env.NEXT_PUBLIC_API_URL || 'http://localhost:8000').replace(/\/$/, '')
export const WC_PROJECT_ID = process.env.NEXT_PUBLIC_WC_PROJECT_ID || ''

export const ENS_APP = (name: string) => `https://sepolia.app.ens.domains/${name}`
export const ETHERSCAN_ADDRESS = (address: string) => `https://sepolia.etherscan.io/address/${address}`
export const ETHERSCAN_TX = (hash: string) => `https://sepolia.etherscan.io/tx/${hash}`
