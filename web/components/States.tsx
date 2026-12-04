import type { ReactNode } from 'react'
import { errorText } from '@/lib/hooks'

export function Loading({ what }: { what: string }) {
  return (
    <p role="status" className="animate-pulse text-muted">
      Loading {what}…
    </p>
  )
}

export function ErrorBox({ error, what }: { error: unknown; what: string }) {
  return (
    <div role="alert" className="rounded-card border border-loss/40 bg-loss/10 px-4 py-3 text-sm">
      <strong className="font-semibold">Could not load {what}.</strong> {errorText(error)}
    </div>
  )
}

export function Empty({ children }: { children: ReactNode }) {
  return <p className="rounded-card border border-dashed border-line px-4 py-6 text-center text-muted">{children}</p>
}

export function Card({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <div className={`rounded-card border-2 border-ink bg-panel p-4 shadow-[4px_4px_0_var(--color-accent)] ${className}`}>{children}</div>
}

export function Pill({ children, tone = 'muted' }: { children: ReactNode; tone?: 'muted' | 'gain' | 'loss' | 'crown' | 'dead' }) {
  const tones = {
    muted: 'border-line text-muted',
    gain: 'border-gain/40 text-gain',
    loss: 'border-loss/40 text-loss',
    crown: 'border-crown/50 text-crown',
    dead: 'border-dead/50 text-dead',
  }
  return <span className={`inline-flex items-center rounded-full border px-2 py-0.5 text-xs ${tones[tone]}`}>{children}</span>
}
