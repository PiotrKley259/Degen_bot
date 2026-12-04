// "Boring stuff": the proofs and the raw ENS records of a bot, kept in a business briefcase.
// It is a native disclosure (details and summary), so it opens with a click, Enter or Space.
import type { ReactNode } from 'react'

export function Briefcase({ hint, children }: { hint: string; children: ReactNode }) {
  return (
    <details className="briefcase">
      <summary>
        <span aria-hidden className="briefcase-handle" />
        <span className="briefcase-body">
          <span aria-hidden className="briefcase-latch" />
          <span className="briefcase-plate">
            <h2 className="text-2xl leading-none [text-shadow:none] sm:text-3xl">Boring stuff</h2>
            <span className="mt-1 block text-sm">{hint}</span>
            <span className="briefcase-cue mt-1 block text-sm font-semibold" />
          </span>
          <span aria-hidden className="briefcase-latch" />
        </span>
      </summary>
      <div className="briefcase-inside">{children}</div>
    </details>
  )
}
