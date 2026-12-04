'use client'

// The trading floor: every live bot from ENS is a broker; open calls from the
// backend become speech bubbles; den messages become crowd chatter. The 3D part
// loads only in the browser; this wrapper holds the data and the story dialog.
import dynamic from 'next/dynamic'
import { useRouter } from 'next/navigation'
import { Component, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useAccount } from 'wagmi'
import type { Call } from '@/lib/api-types'
import { brokerSlots, latestOpenCallPerBot, tickerItems } from '@/lib/floor'
import { errorText, useCalls, useDegens, useDen, useLeaderboard } from '@/lib/hooks'
import type { Chatter } from './Broker3D'
import { PitchDialog } from './PitchDialog'
import { useReducedMotion } from './textures'

const FloorCanvas = dynamic(() => import('./FloorCanvas'), { ssr: false, loading: () => <Status>Opening the trading floor…</Status> })

export function TradingFloor() {
  const router = useRouter()
  const { address } = useAccount()
  const { degens, fleet, bots } = useDegens()
  const calls = useCalls({ status: 'open', limit: 100 })
  const board = useLeaderboard()
  const den = useDen({ limit: 30 })
  const still = useReducedMotion()
  const [open, setOpen] = useState<Call | null>(null)
  const box = useRef<HTMLDivElement>(null)
  const active = useOnScreen(box)
  const webgl = useWebGL()
  const compact = useMedia('(max-width: 639px)')

  const live = useMemo(() => degens?.live ?? [], [degens])
  const slots = useMemo(() => brokerSlots(live), [live])
  const labels = useMemo(() => new Set(live.map((d) => d.label)), [live])
  const proposals = useMemo(() => {
    const m = latestOpenCallPerBot(calls.data?.calls ?? [])
    for (const k of [...m.keys()]) if (!labels.has(k)) m.delete(k)
    return m
  }, [calls.data, labels])
  const fresh = useFreshIds(calls.data?.calls)
  const names = useMemo(() => Object.fromEntries([...(degens?.live ?? []), ...(degens?.dead ?? [])].map((d) => [d.label, d.displayName])), [degens])
  const ticker = useMemo(() => tickerItems(board.data?.ranking ?? [], calls.data?.calls ?? []), [board.data, calls.data])
  const boardData = useMemo(
    () => (board.data ? { rows: board.data.ranking, king: board.data.king, windowDays: board.data.window_days, names } : null),
    [board.data, names],
  )
  const openByVenue = useMemo(() => {
    if (!calls.data) return null
    const out: Record<string, number> = {}
    for (const c of proposals.values()) out[c.venue] = (out[c.venue] ?? 0) + 1
    return out
  }, [calls.data, proposals])
  const king = board.data?.king ?? live.find((d) => d.live?.is_king)?.label ?? null
  const chatter = useChatter(den.data?.messages, labels)

  const backendDown = bots.isError || calls.isError
  const plaque = fleet.isError
    ? `Could not read the fleet from ENS: ${errorText(fleet.error)}`
    : backendDown
      ? 'The brokers are here, but the backend is not answering: no proposals or moods right now.'
      : calls.data && proposals.size === 0 && live.length > 0
        ? 'Quiet market. The degens are staring at charts.'
        : null

  return (
    <section aria-labelledby="floor-h" className="space-y-2">
      <h2 id="floor-h" className="sr-only">
        The trading floor
      </h2>
      <div ref={box} className="relative isolate h-[440px] sm:h-[clamp(460px,calc(100svh-300px),640px)] overflow-hidden rounded-card border border-line bg-[#07080b]">
        {webgl === false ? (
          <Status>The 3D floor needs WebGL, which this browser does not offer. Every proposal is listed below.</Status>
        ) : webgl === null ? null : (
          <FloorBoundary>
            <FloorCanvas
              slots={slots}
              proposals={proposals}
              chatter={chatter}
              fresh={fresh}
              ticker={ticker}
              board={boardData}
              openByVenue={openByVenue}
              me={address}
              king={king}
              still={still}
              compact={compact}
              active={active && !open}
              onOpen={setOpen}
              onVisit={(label) => router.push(`/bot/${label}`)}
            />
          </FloorBoundary>
        )}
        {fleet.isPending && <Status>Reading the fleet from ENS…</Status>}
        {plaque && (
          <p role="status" className="pointer-events-none absolute inset-x-0 bottom-10 mx-auto w-fit max-w-[90%] rounded-full border border-crown/40 bg-black/75 px-4 py-1.5 text-center text-sm text-crown">
            {plaque}
          </p>
        )}
        <p className="pointer-events-none absolute bottom-3 left-3 rounded bg-black/60 px-2 py-1 text-[11px] text-muted">
          {proposals.size > 0 ? 'Click a speech bubble for the story behind the trade' : 'Click a broker to see its ENS records'}
        </p>
      </div>
      <PitchDialog call={open} degen={live.find((d) => d.label === open?.bot)} names={names} onClose={() => setOpen(null)} />
    </section>
  )
}

function Status({ children }: { children: ReactNode }) {
  return (
    <p role="status" className="absolute inset-0 grid place-items-center px-6 text-center text-muted">
      {children}
    </p>
  )
}

class FloorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() {
    return { failed: true }
  }
  render() {
    return this.state.failed ? <Status>The 3D floor could not start on this device. Every proposal is listed below.</Status> : this.props.children
  }
}

function useMedia(query: string): boolean {
  const [match, setMatch] = useState(false)
  useEffect(() => {
    const m = window.matchMedia(query)
    const on = () => setMatch(m.matches)
    on()
    m.addEventListener('change', on)
    return () => m.removeEventListener('change', on)
  }, [query])
  return match
}

function useWebGL(): boolean | null {
  const [ok, setOk] = useState<boolean | null>(null)
  useEffect(() => {
    try {
      const c = document.createElement('canvas')
      setOk(!!(c.getContext('webgl2') ?? c.getContext('webgl')))
    } catch {
      setOk(false)
    }
  }, [])
  return ok
}

/** Render only while the floor is on screen and the tab is visible. */
function useOnScreen(ref: React.RefObject<HTMLElement | null>): boolean {
  const [seen, setSeen] = useState(true)
  const [visible, setVisible] = useState(true)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const io = new IntersectionObserver(([e]) => setSeen(!!e?.isIntersecting), { threshold: 0.05 })
    io.observe(el)
    const onVis = () => setVisible(document.visibilityState === 'visible')
    document.addEventListener('visibilitychange', onVis)
    return () => {
      io.disconnect()
      document.removeEventListener('visibilitychange', onVis)
    }
  }, [ref])
  return seen && visible
}

/** Call ids that appeared after the first load, for 8 seconds: their bubbles pop and their brokers jump. */
function useFreshIds(calls: Call[] | undefined): Set<string> {
  const seen = useRef<Set<string> | null>(null)
  const [fresh, setFresh] = useState<Set<string>>(() => new Set())
  useEffect(() => {
    if (!calls) return
    const ids = calls.map((c) => c.id)
    if (!seen.current) {
      seen.current = new Set(ids)
      return
    }
    const added = ids.filter((id) => !seen.current!.has(id))
    if (added.length === 0) return
    added.forEach((id) => seen.current!.add(id))
    setFresh((f) => new Set([...f, ...added]))
    const timer = setTimeout(() => setFresh((f) => new Set([...f].filter((id) => !added.includes(id)))), 8000)
    return () => clearTimeout(timer)
  }, [calls])
  return fresh
}

/** One den message at a time pops up over its author, every few seconds. Real bot text from the backend. */
function useChatter(messages: { id: string; author: { kind: string; label: string | null }; text: string; stance: string | null }[] | undefined, labels: Set<string>): Chatter | null {
  const pool = useMemo(
    () => (messages ?? []).filter((m) => m.author.kind === 'bot' && m.author.label && labels.has(m.author.label)).slice(0, 16),
    [messages, labels],
  )
  const [i, setI] = useState(0)
  useEffect(() => {
    if (pool.length === 0) return
    const t = setInterval(() => setI((n) => n + 1), 5200)
    return () => clearInterval(t)
  }, [pool.length])
  const m = pool.length ? pool[i % pool.length] : undefined
  if (!m) return null
  const text = m.text.length > 110 ? `${m.text.slice(0, 108).trimEnd()}…` : m.text
  return { label: m.author.label!, text, stance: m.stance, key: `${m.id}:${i}` }
}
