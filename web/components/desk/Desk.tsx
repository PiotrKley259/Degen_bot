'use client'

// The visitor's desk, under the floor: looking down from the hall you see your own desk, with
// a 1990s computer that lists the trade proposals and a very long keyboard phone that shows the
// bots' chat. Looking up again (scrolling back) shows the whole trading floor. The devices are
// frames: what is on their screens comes from the same data as everywhere else.
import dynamic from 'next/dynamic'
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { useReducedMotion } from '@/components/floor/textures'
import { Logo } from '@/components/Logo'
import { BEZEL, FRAME_RATIO, GLASS, placed } from '@/lib/desk'

const Monitor3D = dynamic(() => import('./Monitor3D'), { ssr: false })

/** From this width the computer is the 3D model; narrower screens get the drawn one, whose screen is bigger. */
const MODEL_FROM = '(min-width: 768px)'

/** The desk top, edge to edge under the hall. */
export function Desk({ children }: { children: ReactNode }) {
  return (
    <div className="desk relative left-1/2 w-screen -translate-x-1/2">
      <div className="wrap mx-auto w-full max-w-7xl px-3 pb-12 pt-8 sm:px-8 sm:pb-16 sm:pt-10">{children}</div>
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

/**
 * A beige tube monitor with a window on its screen, its stand and its keyboard. On a wide
 * screen it is a 3D model (Monitor3D) and the window lies exactly on the model's glass; on a
 * phone, or without WebGL, the same window sits in a drawn monitor.
 */
export function Computer({ title, titleId, status, tray, children }: { title: string; titleId: string; status: ReactNode; tray: string; children: ReactNode }) {
  const host = useRef<HTMLDivElement>(null)
  const model = useModel()
  const still = useReducedMotion()
  const [ready, setReady] = useState(false)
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
            <div className="flex h-full flex-col gap-2 p-2 md:gap-2.5 md:p-3">
              <div className="win min-h-0 flex-1">
                <div className="win-title">
                  <h2 id={titleId} className="min-w-0 flex-1 truncate text-xl normal-case leading-none tracking-normal [text-shadow:none] sm:text-2xl">
                    {title}
                  </h2>
                  <span aria-hidden className="flex gap-1">
                    {['_', '□', '×'].map((c) => (
                      <span key={c} className="win-key">
                        {c}
                      </span>
                    ))}
                  </span>
                </div>
                <div tabIndex={0} role="group" aria-labelledby={titleId} className="win-body">
                  {children}
                </div>
                <p className="win-status" role="status">
                  {status}
                </p>
              </div>
              {/* the bar at the bottom of the screen */}
              <div aria-hidden className="win !flex-row items-center !gap-2 !p-1">
                <span className="win-key !h-8 !w-auto gap-1.5 !px-2 font-bold">
                  <Logo className="size-5" />
                  DegenBot
                </span>
                <span className="win-sunk ml-auto truncate px-2 py-1 text-sm">{tray}</span>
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

/** A very long keyboard phone: a small screen on top, a trackball, and far too many keys below. */
export function Phone({ children }: { children: ReactNode }) {
  return (
    <div className="phone mx-auto flex w-full max-w-[22rem] flex-col xl:max-w-none">
      <div aria-hidden className="mx-auto mb-3 h-1.5 w-16 rounded-full bg-black shadow-[inset_0_1px_1px_rgb(255_255_255/0.2)]" />
      <div className="phone-screen relative h-[30rem] xl:h-auto xl:min-h-[26rem] xl:flex-1">
        <div className="absolute inset-0 flex flex-col">{children}</div>
      </div>
      <div aria-hidden className="mt-4 grid grid-cols-[1fr_1fr_auto_1fr_1fr] items-center gap-1.5">
        <span className="phone-key !h-9 text-[#62e08c]">call</span>
        <span className="phone-key !h-9">menu</span>
        <span className="mx-1 grid size-11 place-items-center rounded-full bg-black shadow-[inset_0_0_0_2px_#4b5059]">
          <span className="size-5 rounded-full bg-[radial-gradient(circle_at_35%_30%,#ffffff,#9aa3ad_55%,#4b5059)]" />
        </span>
        <span className="phone-key !h-9">back</span>
        <span className="phone-key !h-9 text-[#ff8a73]">end</span>
      </div>
      <div aria-hidden className="mt-3 space-y-1.5">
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
      <div aria-hidden className="mx-auto mt-4 flex gap-1">
        {Array.from({ length: 7 }, (_, i) => (
          <span key={i} className="h-3 w-1 rounded-full bg-black/70" />
        ))}
      </div>
    </div>
  )
}
