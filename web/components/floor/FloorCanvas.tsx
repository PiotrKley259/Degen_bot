'use client'

// The WebGL part of the trading floor. Loaded only in the browser (next/dynamic).
import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { Suspense, useMemo, useRef } from 'react'
import { PerspectiveCamera, Vector3 } from 'three'
import type { Call } from '@/lib/api-types'
import { botLabels, crowdSlots, fovFor, HOME_VIEW, isCompact, isTall, mainBoard, type BrokerSlot, type CameraView, type Screen, type TickerItem } from '@/lib/floor'
import { Ribbon } from './Boards'
import { Broker3D } from './Broker3D'
import { Crowd } from './Crowd'
import { Hall } from './Hall'

export type FloorProps = {
  view: CameraView
  /** Bubbles, name tags and chatter: only on the live floor (home, top of the page). */
  overlays: boolean
  slots: BrokerSlot[]
  proposals: Map<string, Call>
  fresh: Set<string>
  ticker: TickerItem[]
  /** What the tape says while it has no prices. */
  tickerNote: string
  me: string | undefined
  king: string | null
  still: boolean
  /** The window's size: it decides where the bots' texts go. */
  screen: Screen
  active: boolean
  onOpen: (call: Call) => void
  onVisit: (label: string) => void
}

export default function FloorCanvas(p: FloorProps) {
  const tall = isTall(p.screen.width / p.screen.height)
  const eye = (tall && HOME_VIEW.tall ? HOME_VIEW.tall : HOME_VIEW).pos[2]
  const crowd = useMemo(() => crowdSlots(isCompact(p.screen) ? 48 : 92, p.slots, 7, tall ? 8 : 9, eye), [p.slots, p.screen, tall, eye])
  const board = useMemo(() => mainBoard(p.screen), [p.screen])
  const labels = useMemo(() => botLabels(p.slots.map((s) => ({ key: s.degen.label, x: s.x, z: s.z })), new Set(p.proposals.keys()), p.screen), [p.slots, p.proposals, p.screen])
  // Bubbles pop out left to right on first load.
  const order = useMemo(() => {
    const labels = p.slots.filter((s) => p.proposals.has(s.degen.label)).sort((a, b) => a.x - b.x).map((s) => s.degen.label)
    return new Map(labels.map((l, i) => [l, i]))
  }, [p.slots, p.proposals])

  return (
    <Canvas
      shadows
      dpr={p.overlays ? [1, 1.75] : [1, 1.25]}
      frameloop={p.active ? 'always' : 'never'}
      camera={{ position: HOME_VIEW.pos, fov: 44, near: 0.5, far: 120 }}
      gl={{ antialias: true }}
      onPointerMissed={() => (document.body.style.cursor = '')}
    >
      <CameraRig view={p.view} still={p.still} />
      <Suspense fallback={null}>
        <Hall />
      </Suspense>
      <Ribbon items={p.ticker} note={p.tickerNote} still={p.still} board={board} />
      <Suspense fallback={null}>
        <Crowd spots={crowd} still={p.still} />
      </Suspense>
      <Suspense fallback={null}>
        {p.slots.map((s) => {
          const call = p.proposals.get(s.degen.label)
          return (
            <Broker3D
              key={s.degen.label}
              slot={s}
              call={call}
              labels={labels.get(s.degen.label)}
              fresh={!!call && p.fresh.has(call.id)}
              order={order.get(s.degen.label) ?? 0}
              mine={!!p.me && s.degen.owner?.toLowerCase() === p.me.toLowerCase()}
              king={s.degen.label === p.king}
              overlays={p.overlays}
              onOpen={p.onOpen}
              onVisit={p.onVisit}
            />
          )
        })}
      </Suspense>
    </Canvas>
  )
}

/**
 * The camera glides to the page's spot in the hall, then drifts a little and follows the
 * pointer. Tall, narrow screens use a wider lens and the view's own tall spot, or stand
 * further back when the view has none.
 */
function CameraRig({ view, still }: { view: CameraView; still: boolean }) {
  const { camera, size } = useThree()
  const look = useRef<Vector3 | null>(null)
  const pos = useMemo(() => new Vector3(), [])
  const lookTarget = useMemo(() => new Vector3(), [])
  useFrame(({ clock, pointer }, delta) => {
    const cam = camera as PerspectiveCamera
    const aspect = size.width / size.height
    const tall = isTall(aspect)
    const fov = fovFor(aspect)
    if (cam.fov !== fov) {
      cam.fov = fov
      cam.updateProjectionMatrix()
    }
    const v = tall && view.tall ? view.tall : view
    const k = tall && !view.tall ? Math.min(1.9, 1 + (1.1 - aspect) * 1.2) : 1
    const sweep = still || !view.sweep ? 0 : Math.sin(clock.elapsedTime * 0.09) * (tall ? 0.25 : 0.6)
    const px = still ? 0 : pointer.x * (tall ? 0.15 : 0.8)
    const py = still ? 0 : pointer.y * 0.3
    lookTarget.set(v.look[0] + sweep * 0.4, v.look[1], v.look[2])
    pos.set(lookTarget.x + (v.pos[0] - v.look[0]) * k + sweep + px, v.look[1] + (v.pos[1] - v.look[1]) * k + py, v.look[2] + (v.pos[2] - v.look[2]) * k)
    if (!look.current) {
      look.current = lookTarget.clone()
      cam.position.copy(pos)
    }
    // time-based easing: the same glide at any frame rate (about half a second to settle)
    const ease = still ? 1 : 1 - Math.exp(-Math.min(delta, 0.25) * 2.2)
    cam.position.lerp(pos, ease)
    look.current.lerp(lookTarget, ease)
    cam.lookAt(look.current)
  })
  return null
}
