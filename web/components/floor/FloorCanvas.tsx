'use client'

// The WebGL part of the trading floor. Loaded only in the browser (next/dynamic).
import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { useMemo, useRef } from 'react'
import { PerspectiveCamera, Vector3 } from 'three'
import type { Call } from '@/lib/api-types'
import { bubbleLevels, crowdSlots, POSTS, type BrokerSlot, type CameraView, type TickerItem } from '@/lib/floor'
import { BigBoard, TickerTape } from './Boards'
import { Broker3D, CAMERA_HOME, type Chatter } from './Broker3D'
import { Crowd } from './Crowd'
import { Hall } from './Hall'
import { InkPrint } from './InkPrint'
import { TradingPost } from './TradingPost'

export type FloorProps = {
  view: CameraView
  /** Bubbles, name tags and chatter: only on the live floor (home, top of the page). */
  overlays: boolean
  slots: BrokerSlot[]
  proposals: Map<string, Call>
  chatter: Chatter | null
  fresh: Set<string>
  ticker: TickerItem[]
  openByVenue: Record<string, number> | null
  me: string | undefined
  king: string | null
  still: boolean
  /** Phone-sized canvas: bubbles need more room across, chatter stays off. */
  compact: boolean
  active: boolean
  onOpen: (call: Call) => void
  onVisit: (label: string) => void
}

export default function FloorCanvas(p: FloorProps) {
  const crowd = useMemo(() => crowdSlots(p.compact ? 70 : 110, p.slots), [p.slots, p.compact])
  const levels = useMemo(() => bubbleLevels(p.slots.filter((s) => p.proposals.has(s.degen.label)).map((s) => ({ key: s.degen.label, x: s.x, z: s.z })), p.compact ? 6.5 : 3), [p.slots, p.proposals, p.compact])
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
      camera={{ position: [CAMERA_HOME.x, CAMERA_HOME.y, CAMERA_HOME.z], fov: 44, near: 0.1, far: 80 }}
      gl={{ antialias: true }}
      onPointerMissed={() => (document.body.style.cursor = '')}
    >
      <CameraRig view={p.view} still={p.still} />
      <Hall />
      <InkPrint />
      <BigBoard items={p.ticker} />
      <TickerTape items={p.ticker} still={p.still} />
      {Object.entries(POSTS).map(([id, post]) => (
        <TradingPost key={id} id={id} post={post} open={p.openByVenue ? (p.openByVenue[id] ?? 0) : null} />
      ))}
      <Crowd spots={crowd} still={p.still} />
      {p.slots.map((s) => {
        const call = p.proposals.get(s.degen.label)
        return (
          <Broker3D
            key={s.degen.label}
            slot={s}
            call={call}
            chatter={!p.compact && p.chatter?.label === s.degen.label ? p.chatter : null}
            level={levels.get(s.degen.label) ?? 0}
            fresh={!!call && p.fresh.has(call.id)}
            order={order.get(s.degen.label) ?? 0}
            mine={!!p.me && s.degen.owner?.toLowerCase() === p.me.toLowerCase()}
            king={s.degen.label === p.king}
            still={p.still}
            overlays={p.overlays}
            onOpen={p.onOpen}
            onVisit={p.onVisit}
          />
        )
      })}
    </Canvas>
  )
}

/**
 * The camera glides to the page's spot in the hall, then drifts a little and
 * follows the pointer. Narrow screens use a wider lens, stand further back and,
 * on the live floor, sweep slowly along the line of brokers.
 */
function CameraRig({ view, still }: { view: CameraView; still: boolean }) {
  const { camera, size } = useThree()
  const look = useRef<Vector3 | null>(null)
  const shift = useRef(0)
  const pos = useMemo(() => new Vector3(), [])
  const lookTarget = useMemo(() => new Vector3(), [])
  useFrame(({ clock, pointer }, delta) => {
    const cam = camera as PerspectiveCamera
    const aspect = size.width / size.height
    const tall = aspect < 1.1
    const fov = tall ? 62 : 44
    if (cam.fov !== fov) {
      cam.fov = fov
      cam.updateProjectionMatrix()
    }
    const k = tall ? Math.min(1.9, 1 + (1.1 - aspect) * 1.2) : 1
    const t = clock.elapsedTime
    const sweep = still || !view.sweep ? 0 : Math.sin(t * 0.09) * (tall ? 1.2 : 0.7)
    const px = still ? 0 : pointer.x * (tall ? 0.3 : 1.2)
    const py = still ? 0 : pointer.y * 0.4
    lookTarget.set(view.look[0] + sweep * 0.5, view.look[1] - (tall ? 0.9 : 0), view.look[2])
    pos.set(
      lookTarget.x + (view.pos[0] - view.look[0]) * k + sweep + px,
      view.look[1] + (view.pos[1] - view.look[1]) * k + py,
      view.look[2] + (view.pos[2] - view.look[2]) * k,
    )
    if (!look.current) {
      look.current = lookTarget.clone()
      cam.position.copy(pos)
    }
    // time-based easing: the same glide at any frame rate (about half a second to settle)
    const ease = still ? 1 : 1 - Math.exp(-Math.min(delta, 0.25) * 2.2)
    cam.position.lerp(pos, ease)
    look.current.lerp(lookTarget, ease)
    cam.lookAt(look.current)
    // lens shift: slide the picture down without tilting the camera, so the floor fills
    // the lower part of the screen under the landing's stock panel
    shift.current += ((view.shift ?? 0) * (tall ? 1.3 : 1) - shift.current) * ease
    if (Math.abs(shift.current) < 0.002) {
      if (cam.view?.enabled) cam.clearViewOffset()
    } else {
      cam.setViewOffset(size.width, size.height, 0, -shift.current * size.height, size.width, size.height)
    }
  })
  return null
}
