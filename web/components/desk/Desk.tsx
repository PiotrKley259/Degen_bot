'use client'

// The visitor's desk, under the floor: looking down from the hall you see your own desk, with
// a 1990s computer that lists the trade proposals, a very long keyboard phone that shows the
// bots' chat, an ashtray and a bottle of beer. Looking up again (scrolling back) shows the
// whole trading floor. The devices are frames: what is on their screens comes from the same
// data as everywhere else.
import dynamic from 'next/dynamic'
import Link from 'next/link'
import { useEffect, useId, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { useAccount } from 'wagmi'
import { DenFeed } from '@/components/DenFeed'
import type { Degen } from '@/lib/degens'
import { useReducedMotion } from '@/components/floor/textures'
import { ARROW, Logo } from '@/components/Logo'
import { BEZEL, FRAME_RATIO, FRAME_WIDE, GLASS, placed } from '@/lib/desk'

const Monitor3D = dynamic(() => import('./Monitor3D'), { ssr: false })

/** From this width the computer is the 3D model; narrower screens get the drawn one, whose screen is bigger. */
const MODEL_FROM = '(min-width: 768px)'

/** The desk top, edge to edge under the hall. */
export function Desk({ children }: { children: ReactNode }) {
  return (
    <div className="desk">
      <div className="mx-auto w-full max-w-[120rem] px-3 pb-10 pt-6 sm:px-8 sm:pb-12 sm:pt-7">{children}</div>
    </div>
  )
}

/** What stands on the desk, sized so that on a wide screen all of it is in view at once. */
export function DeskScene({ children }: { children: ReactNode }) {
  return (
    <div className="desk-scene" style={{ '--frame-wide': FRAME_WIDE } as CSSProperties}>
      {children}
    </div>
  )
}

/** True on a screen wide enough for the model, in a browser that can draw it. */
function useModel() {
  const [on, setOn] = useState(false)
  useEffect(() => {
    const wide = window.matchMedia(MODEL_FROM)
    const able = (() => {
      try {
        const c = document.createElement('canvas')
        return !!(c.getContext('webgl2') ?? c.getContext('webgl'))
      } catch {
        return false
      }
    })()
    const update = () => setOn(able && wide.matches)
    update()
    wide.addEventListener('change', update)
    return () => wide.removeEventListener('change', update)
  }, [])
  return on
}

type WindowState = 'open' | 'small' | 'large'

/**
 * A beige tube monitor with a window on its screen, and its stand. On a wide screen it is a 3D
 * model (Monitor3D) and the window lies exactly on the model's glass; on a phone, or without
 * WebGL, the same window sits in a drawn monitor. The window's three buttons work: the first
 * puts it away in the bar at the bottom of the screen, the second opens it over the whole page
 * and brings it back, the third closes whichever of the two it is in.
 */
export function Computer({ title, titleId, status, tray, children }: { title: string; titleId: string; status: ReactNode; tray: string; children: ReactNode }) {
  const host = useRef<HTMLDivElement>(null)
  const body = useRef<HTMLDivElement>(null)
  const grow = useRef<HTMLButtonElement>(null)
  const model = useModel()
  const still = useReducedMotion()
  const [ready, setReady] = useState(false)
  const [win, setWin] = useState<WindowState>('open')
  const large = win === 'large'

  // the large window closes on Escape, takes the focus when it opens and gives it back after
  const wasLarge = useRef(false)
  useEffect(() => {
    if (large) body.current?.focus()
    else if (wasLarge.current) grow.current?.focus()
    wasLarge.current = large
    if (!large) return
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setWin('open')
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [large])

  const glass = placed(GLASS)
  const bezel = placed(BEZEL)
  const vars = {
    '--frame': FRAME_RATIO,
    '--gl': glass.left,
    '--gt': glass.top,
    '--gw': glass.width,
    '--gh': glass.height,
    '--bl': bezel.left,
    '--bt': bezel.top,
    '--bw': bezel.width,
    '--bh': bezel.height,
  } as CSSProperties
  return (
    <div ref={host} className="computer flex min-w-0 flex-col items-center" style={vars}>
      {model && <Monitor3D host={host} still={still} onReady={() => setReady(true)} />}
      {/* the drawn case stands in at the model's place until the model is on screen */}
      <div aria-hidden className={`crt-shell ${model && ready ? 'opacity-0' : ''}`} />
      <div className="crt w-full">
        <div className="crt-tube">
          <div className="crt-glass">
            <div className="@container flex h-full flex-col gap-2 p-2 md:gap-2.5 md:p-3">
              {large && <div aria-hidden className="win-veil" onClick={() => setWin('open')} />}
              <div className={`win min-h-0 flex-1 ${large ? 'win-large' : ''} ${win === 'small' ? '!hidden' : ''}`}>
                <div className="win-title">
                  <h2 id={titleId} className="min-w-0 flex-1 truncate text-xl normal-case leading-none tracking-normal [text-shadow:none] sm:text-2xl">
                    {title}
                  </h2>
                  <span className="flex gap-1">
                    <button type="button" className="win-key" aria-label="Put the window away" onClick={() => setWin('small')}>
                      <span aria-hidden>_</span>
                    </button>
                    <button ref={grow} type="button" className="win-key" aria-label={large ? 'Back to the size of the screen' : 'Open the window larger'} aria-pressed={large} onClick={() => setWin(large ? 'open' : 'large')}>
                      <span aria-hidden>{large ? '❐' : '□'}</span>
                    </button>
                    <button type="button" className="win-key" aria-label={large ? 'Close the large window' : 'Close the window'} onClick={() => setWin(large ? 'open' : 'small')}>
                      <span aria-hidden>×</span>
                    </button>
                  </span>
                </div>
                <div ref={body} tabIndex={0} role="group" aria-labelledby={titleId} className="win-body">
                  {children}
                </div>
                <p className="win-status" role="status">
                  {status}
                </p>
              </div>
              {win === 'small' && <div aria-hidden className="flex-1" />}
              {/* the bar at the bottom of the screen: the window's button brings it back or puts it away */}
              <div className="win !flex-row items-center !gap-2 !p-1">
                <span aria-hidden className="win-key !h-9 !w-auto gap-1.5 !px-2 font-bold">
                  <Logo className="size-5" />
                  DegenBot
                </span>
                <button
                  type="button"
                  className={`win-key !h-9 !w-auto min-w-0 !justify-start !px-2 text-sm font-semibold ${win === 'small' ? '' : 'win-key-down'}`}
                  aria-pressed={win !== 'small'}
                  onClick={() => setWin(win === 'small' ? 'open' : 'small')}
                >
                  <span className="truncate">{title}</span>
                </button>
                <span aria-hidden className="win-sunk ml-auto hidden shrink-0 px-2 py-1 text-sm @lg:block">
                  {tray}
                </span>
              </div>
            </div>
          </div>
        </div>
        <div aria-hidden className="crt-chin flex items-center gap-3 px-2 pt-3">
          <span className="display text-lg text-[#6d654f]">DegenBot</span>
          <span className="ml-auto size-3 rounded-full bg-[#3ddc6a] shadow-[0_0_6px_#3ddc6a,inset_0_-1px_1px_rgb(0_0_0/0.4)]" />
          <span className="h-4 w-9 rounded-sm border border-[#8f866d] bg-[#bdb399] shadow-[inset_0_1px_0_#efe8d5]" />
        </div>
      </div>
      <div aria-hidden className="crt-neck" />
      <div aria-hidden className="crt-foot" />
    </div>
  )
}

const ROWS = ['QWERTYUIOP', 'ASDFGHJKL⌫', '⇧ZXCVBNM.↵']

/**
 * A very long keyboard phone: a screen on top, a trackball, and far too many keys below. One
 * key works: the green call key rings up the page where you adopt a bot of your own.
 */
export function Phone({ degens }: { degens: Degen[] }) {
  const [open, setOpen] = useState(true)
  const pickerId = useId()
  const { address } = useAccount()
  return (
    <div className="phone flex flex-col">
      <div aria-hidden className="mx-auto mb-3 h-1.5 w-16 shrink-0 rounded-full bg-black shadow-[inset_0_1px_1px_rgb(255_255_255/0.2)]" />
      <div className="phone-screen relative">
        <div className="absolute inset-0 flex flex-col">
          <DenFeed degens={degens} limit={20} look="phone" picker={{ id: pickerId, open, close: () => setOpen(false) }} />
        </div>
      </div>
      <div className="mt-3 grid shrink-0 grid-cols-[1fr_1fr_auto_1fr_1fr] items-center gap-1.5">
        <Link href="/adopt" className="phone-key phone-call" aria-label="Call: adopt a degen of your own" title="Adopt a degen of your own">
          call
        </Link>
        <button type="button" className="phone-key !h-11 cursor-pointer" disabled={!address} aria-controls={pickerId} aria-expanded={open}
          aria-label={open ? 'Hide recipient picker' : 'Show recipient picker'} onClick={() => setOpen(!open)}>
          {open ? 'Hide To' : 'Show To'}
        </button>
        <span aria-hidden className="mx-1 grid size-11 place-items-center rounded-full bg-black shadow-[inset_0_0_0_2px_#4b5059]">
          <span className="size-5 rounded-full bg-[radial-gradient(circle_at_35%_30%,#ffffff,#9aa3ad_55%,#4b5059)]" />
        </span>
        <span aria-hidden className="phone-key !h-11">
          back
        </span>
        <span aria-hidden className="phone-key !h-11 text-[#ff8a73]">
          end
        </span>
      </div>
      <div aria-hidden className="mt-2.5 shrink-0 space-y-1.5">
        {ROWS.map((row) => (
          <div key={row} className="grid grid-cols-10 gap-1">
            {[...row].map((k) => (
              <span key={k} className="phone-key">
                {k}
              </span>
            ))}
          </div>
        ))}
        <div className="grid grid-cols-10 gap-1">
          <span className="phone-key col-span-2">alt</span>
          <span className="phone-key">0</span>
          <span className="phone-key col-span-4">space</span>
          <span className="phone-key">sym</span>
          <span className="phone-key col-span-2">shift</span>
        </div>
      </div>
      <div aria-hidden className="mx-auto mt-3 flex shrink-0 gap-1">
        {Array.from({ length: 7 }, (_, i) => (
          <span key={i} className="h-2.5 w-1 rounded-full bg-black/70" />
        ))}
      </div>
    </div>
  )
}

/** A glass ashtray seen from above with a lit cigarette on its rim, and its smoke. Clicking it leads to the calmest bot. */
export function Ashtray({ pick }: { pick?: Pick }) {
  return (
    <div className="ashtray relative">
      <Picked pick={pick}>
        <AshtrayDrawing />
      </Picked>
      <Smoke />
    </div>
  )
}

/** A bot that a thing on the desk leads to: where, and the sentence that says so. */
export type Pick = { href: string; label: string }

/** A thing on the desk: a link to its bot once the backend has named one, plain scenery before. */
function Picked({ pick, children }: { pick?: Pick; children: ReactNode }) {
  if (!pick) return <div aria-hidden>{children}</div>
  return (
    <Link href={pick.href} className="desk-pick" aria-label={pick.label} data-tip={pick.label}>
      {children}
    </Link>
  )
}

/**
 * How each puff of smoke drifts: sideways by the end of its rise (in vw), and how large it
 * grows. The drift is small and to both sides, so the column stays over the ashtray's own
 * strip of the desk and never crosses the computer's screen.
 */
const PUFFS = [
  [1.2, 2.4], [-1.6, 3], [0.4, 2.1], [2, 3.3], [-0.8, 2.7], [-2, 2.3], [1.6, 3.2], [0, 2.9], [-1.2, 2.5], [0.8, 3.4],
  [1.8, 2.6], [-0.4, 3.1], [-1.8, 2.2], [0.6, 3], [1, 2.8], [-1, 3.3], [0.2, 2.4], [-1.4, 2.9],
] as const

/**
 * The cigarette's smoke: it rises from the ashtray over the desk and ends a little way into the
 * first screen, so from the floor a wisp shows at the bottom and leads down to the desk.
 * Scenery; it stands still under reduced motion.
 */
function Smoke() {
  return (
    <div aria-hidden className="plume">
      {PUFFS.map(([x, grow], i) => (
        <span key={i} className="puff" style={{ '--i': i, '--n': PUFFS.length, '--x': `${x}vw`, '--s': grow } as CSSProperties} />
      ))}
    </div>
  )
}

function AshtrayDrawing() {
  return (
    <svg aria-hidden viewBox="0 0 170 130" className="w-full overflow-visible">
      <ellipse cx="78" cy="84" rx="62" ry="40" fill="#000000" opacity="0.32" transform="translate(8 8)" />
      {/* the dish */}
      <ellipse cx="78" cy="78" rx="62" ry="40" fill="#5b6b78" stroke="#1c252d" strokeWidth="2.5" />
      <ellipse cx="78" cy="78" rx="62" ry="40" fill="url(#ash-glass)" />
      <ellipse cx="78" cy="81" rx="43" ry="25" fill="#2b353d" stroke="#141b21" strokeWidth="2" />
      <path d="M40 66 q36 -22 76 0" fill="none" stroke="#ffffff" strokeOpacity="0.5" strokeWidth="3" strokeLinecap="round" />
      {/* ash and a stub */}
      <g fill="#aeb4b8">
        <circle cx="66" cy="84" r="4" />
        <circle cx="74" cy="90" r="3" />
        <circle cx="88" cy="86" r="5" />
        <circle cx="80" cy="79" r="2.5" />
      </g>
      <g transform="rotate(28 96 88)">
        <rect x="88" y="84" width="20" height="7" rx="2" fill="#d9a05b" stroke="#6b4a22" strokeWidth="1.2" />
      </g>
      {/* the cigarette, across the rim */}
      <g transform="rotate(-24 60 70)">
        <rect x="-18" y="64" width="34" height="11" rx="2.5" fill="#e0a25a" stroke="#6b4a22" strokeWidth="1.5" />
        <rect x="16" y="64" width="70" height="11" fill="#fbfaf5" stroke="#8a8f94" strokeWidth="1.5" />
        <rect x="86" y="64" width="9" height="11" rx="2" fill="#6f7479" stroke="#3a3f44" strokeWidth="1.2" />
        <rect x="93" y="65.5" width="5" height="8" rx="2" fill="#ff7a2b" className="ember" />
        <path d="M-12 67 h24 M20 67 h62" stroke="#ffffff" strokeOpacity="0.7" strokeWidth="1.5" />
      </g>
      <defs>
        <radialGradient id="ash-glass" cx="35%" cy="30%" r="80%">
          <stop offset="0" stopColor="#ffffff" stopOpacity="0.45" />
          <stop offset="0.6" stopColor="#ffffff" stopOpacity="0" />
        </radialGradient>
      </defs>
    </svg>
  )
}

/** A brown bottle of beer with the house's arrow on its label. Clicking it leads to the most degenerate bot. */
export function Bottle({ pick }: { pick?: Pick }) {
  return (
    <Picked pick={pick}>
      <BottleDrawing />
    </Picked>
  )
}

function BottleDrawing() {
  const points = (list: readonly (readonly [number, number])[], at: [number, number], k: number) => list.map(([x, y]) => `${at[0] + x * k},${at[1] + y * k}`).join(' ')
  return (
    <svg aria-hidden viewBox="0 0 100 300" className="w-full overflow-visible">
      <defs>
        <linearGradient id="bottle-glass" x1="0" x2="1">
          <stop offset="0" stopColor="#3a1d08" />
          <stop offset="0.22" stopColor="#8a4a14" />
          <stop offset="0.5" stopColor="#6a340c" />
          <stop offset="1" stopColor="#2a1405" />
        </linearGradient>
      </defs>
      {/* its shadow on the desk, to the right like the monitor's */}
      <ellipse cx="74" cy="288" rx="46" ry="9" fill="#000000" opacity="0.36" />
      {/* glass: neck, shoulders, body */}
      <path d="M41 26 h18 v62 q0 14 12 26 q7 8 7 22 v140 q0 14 -14 14 h-28 q-14 0 -14 -14 v-140 q0 -14 7 -22 q12 -12 12 -26 z" fill="url(#bottle-glass)" stroke="#1c0d03" strokeWidth="2.5" />
      <path d="M32 140 v126" stroke="#ffffff" strokeOpacity="0.34" strokeWidth="5" strokeLinecap="round" />
      <path d="M46 34 v50" stroke="#ffffff" strokeOpacity="0.3" strokeWidth="3" strokeLinecap="round" />
      {/* the cap */}
      <path d="M38 12 h24 l3 14 h-30 z" fill="#e8c45a" stroke="#6e5512" strokeWidth="2" />
      <path d="M40 26 v-5 M45 26 v-5 M50 26 v-5 M55 26 v-5 M60 26 v-5" stroke="#6e5512" strokeWidth="1.5" />
      {/* neck band and label */}
      <rect x="39.5" y="56" width="21" height="16" fill="#f3ecd8" stroke="#1c0d03" strokeWidth="1.5" />
      <rect x="24" y="158" width="52" height="78" rx="4" fill="#f3ecd8" stroke="#1c0d03" strokeWidth="2" />
      <rect x="29" y="163" width="42" height="68" rx="2" fill="none" stroke="#0b4ea2" strokeWidth="1.5" />
      <polyline points={points(ARROW.line, [32, 172], 0.9)} fill="none" stroke="#ff8a1f" strokeWidth="5" strokeLinejoin="miter" />
      <polygon points={points(ARROW.head, [32, 172], 0.9)} fill="#ff8a1f" />
      <path d="M34 216 h32 M38 223 h24" stroke="#0b1626" strokeWidth="3" strokeLinecap="round" />
    </svg>
  )
}
