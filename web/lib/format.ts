// Plain number and time formatting. Numbers stay plain: no rounding tricks.
const usdFmt = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 2 })
const priceFmt = new Intl.NumberFormat('en-US', { maximumSignificantDigits: 6 })

export const usd = (n: number) => usdFmt.format(n)
export const signedUsd = (n: number) => `${n > 0 ? '+' : n < 0 ? '-' : ''}${usdFmt.format(Math.abs(n))}`
export const pct = (n: number) => `${n > 0 ? '+' : ''}${n.toFixed(2)}%`
export const price = (n: number) => priceFmt.format(n)
export const score = (n: number | null) => (n === null ? 'not ranked yet' : n.toFixed(2))
export const shortAddress = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`
export const gainClass = (n: number) => (n > 0 ? 'text-gain' : n < 0 ? 'text-loss' : 'text-muted')

export function timeAgo(iso: string | number, now = Date.now()): string {
  const t = typeof iso === 'number' ? iso * 1000 : Date.parse(iso)
  const s = Math.round((now - t) / 1000)
  if (!Number.isFinite(s)) return ''
  if (s < 45) return 'just now'
  if (s < 3600) return `${Math.round(s / 60)} min ago`
  if (s < 86400) return `${Math.round(s / 3600)} h ago`
  return `${Math.round(s / 86400)} d ago`
}

export const isoDate = (iso: string) => new Date(iso).toISOString().slice(0, 10)
