'use client'

// The exchange hall behind the whole site. Every live bot from ENS is a broker;
// open calls from the backend become speech bubbles; den messages become crowd
// chatter. The hall stays mounted across pages and the camera moves to each
// page's spot. On the home page, at the top, the floor is live and clickable;
// everywhere else it is a dimmed, inert backdrop behind the content panels.
// The 3D part loads only in the browser; this component holds the data and the
// story dialog.
import dynamic from 'next/dynamic'
import { usePathname, useRouter } from 'next/navigation'
import { Component, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useAccount } from 'wagmi'
import type { Call } from '@/lib/api-types'
import { brokerSlots, cameraViewFor, latestOpenCallPerBot, tickerItems } from '@/lib/floor'
import { errorText, useCalls, useDegens, useDen, useLeaderboard } from '@/lib/hooks'
import type { Chatter } from './Broker3D'
import { PitchDialog } from './PitchDialog'
import { useReducedMotion } from './textures'

const FloorCanvas = dynamic(() => import('./FloorCanvas'), { ssr: false })

export function FloorStage() {
  const router = useRouter()
  const path = usePathname()
  const home = path === '/'
  const { address } = useAccount()
  const { degens, fleet, bots } = useDegens()
  const calls = useCalls({ status: 'open', limit: 100 })
  const board = useLeaderboard()
  const den = useDen({ limit: 30 })
  const still = useReducedMotion()
  const [open, setOpen] = useState<Call | null>(null)
  const visible = useTabVisible()
  const { scrolled, shade } = useScrollShade(home)
  const live = home && !scrolled
  const webgl = useWebGL()
  const compact = useMedia('(max-width: 639px)')

  const alive = useMemo(() => degens?.live ?? [], [degens])
  const slots = useMemo(() => brokerSlots(alive), [alive])
  const labels = useMemo(() => new Set(alive.map((d) => d.label)), [alive])
  const view = useMemo(() => cameraViewFor(path, slots), [path, slots])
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
  const king = board.data?.king ?? alive.find((d) => d.live?.is_king)?.label ?? null
  const chatter = useChatter(den.data?.messages, labels)

  const backendDown = bots.isError || calls.isError
  const plaque = fleet.isError
    ? `Could not read the fleet from ENS: ${errorText(fleet.error)}`
    : backendDown
      ? 'The brokers are here, but the backend is not answering: no proposals or moods right now.'
      : calls.data && proposals.size === 0 && alive.length > 0
        ? 'Quiet market. The degens are staring at charts.'
        : null

  return (
    <>
      <div className="fixed inset-0 z-0 overflow-hidden" inert={!live} aria-hidden={live ? undefined : true}>
        {webgl === false ? (
          <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_50%_30%,#3a2b1d_0%,#0c0a08_70%)]" />
        ) : webgl === null ? null : (
          <FloorBoundary>
            <FloorCanvas
              view={view}
              overlays={live}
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
              active={visible && !open}
              onOpen={setOpen}
              onVisit={(label) => router.push(`/bot/${label}`)}
            />
          </FloorBoundary>
        )}
        {/* darkens the hall behind the content; on the home page it fades in as you scroll */}
        <div
          ref={shade}
          className="pointer-events-none absolute inset-0 z-[70] bg-[linear-gradient(180deg,rgb(12_10_8/0.66)_0%,rgb(12_10_8/0.84)_45%,rgb(12_10_8/0.92)_100%)] backdrop-blur-[3px]"
          style={{ opacity: home ? 0 : 1 }}
        />
        {live && plaque && (
          <p role="status" className="pointer-events-none absolute inset-x-0 top-36 z-[71] mx-auto w-fit max-w-[90%] rounded-full border border-crown/40 bg-black/75 px-4 py-1.5 text-center text-sm text-crown">
            {plaque}
          </p>
        )}
        {live && webgl === false && <Status>The 3D floor needs WebGL, which this browser does not offer. Every proposal is listed below.</Status>}
      </div>
      <PitchDialog call={open} degen={alive.find((d) => d.label === open?.bot)} names={names} onClose={() => setOpen(null)} />
    </>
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

/** Render only while the tab is visible. */
function useTabVisible(): boolean {
  const [visible, setVisible] = useState(true)
  useEffect(() => {
    const on = () => setVisible(document.visibilityState === 'visible')
    document.addEventListener('visibilitychange', on)
    return () => document.removeEventListener('visibilitychange', on)
  }, [])
  return visible
}

/**
 * On the home page the floor is live until you scroll a third of a screen;
 * the shade over the hall fades in with the scroll. Elsewhere it is always shaded.
 */
function useScrollShade(home: boolean) {
  const shade = useRef<HTMLDivElement>(null)
  const [scrolled, setScrolled] = useState(!home)
  useEffect(() => {
    let frame = 0
    const update = () => {
      frame = 0
      const vh = window.innerHeight
      const y = window.scrollY
      if (shade.current) shade.current.style.opacity = String(home ? Math.min(1, y / (vh * 0.6)) : 1)
      setScrolled(!home || y > vh * 0.35)
    }
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(update)
    }
    update()
    window.addEventListener('scroll', onScroll, { passive: true })
    window.addEventListener('resize', onScroll)
    return () => {
      cancelAnimationFrame(frame)
      window.removeEventListener('scroll', onScroll)
      window.removeEventListener('resize', onScroll)
    }
  }, [home])
  return { scrolled, shade }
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
