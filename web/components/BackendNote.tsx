'use client'

import { errorText } from '@/lib/hooks'

/** Shown when the backend is down: ENS data still works, numbers are missing. */
export function BackendNote({ error }: { error: unknown }) {
  if (!error) return null
  return (
    <p role="status" className="rounded-md border border-crown/40 bg-crown/10 px-3 py-2 text-sm">
      Live numbers are unavailable ({errorText(error)}). Names and records below come straight from ENS.
    </p>
  )
}
