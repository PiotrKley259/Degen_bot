'use client'

// The WebGL part of the trading floor. Loaded only in the browser (next/dynamic).
import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { useMemo } from 'react'
import { PerspectiveCamera, Vector3 } from 'three'
import type { Call } from '@/lib/api-types'
import { bubbleLevels, crowdSlots, POSTS, type BrokerSlot, type TickerItem } from '@/lib/floor'
import { BigBoard, TickerTape, type BoardData } from './Boards'
import { Broker3D, CAMERA_HOME, type Chatter } from './Broker3D'
import { Crowd } from './Crowd'
import { Hall } from './Hall'
import { TradingPost } from './TradingPost'

export type FloorProps = {
  slots: BrokerSlot[]
  proposals: Map<string, Call>
  chatter: Chatter | null
  fresh: Set<string>
  ticker: TickerItem[]
  board: BoardData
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
  const crowd = useMemo(() => crowdSlots(34, p.slots), [p.slots])
  const levels = useMemo(() => bubbleLevels(p.slots.filter((s) => p.proposals.has(s.degen.label)).map((s) => ({ key: s.degen.label, x: s.x, z: s.z })), p.compact ? 6.5 : 3), [p.slots, p.proposals, p.compact])
  // Bubbles pop out left to right on first load.
  const order = useMemo(() => {
    const labels = p.slots.filter((s) => p.proposals.has(s.degen.label)).sort((a, b) => a.x - b.x).map((s) => s.degen.label)
    return new Map(labels.map((l, i) => [l, i]))
  }, [p.slots, p.proposals])

  return (
    <Canvas
      shadows
      dpr={[1, 1.75]}
      frameloop={p.active ? 'always' : 'never'}
      camera={{ position: [CAMERA_HOME.x, CAMERA_HOME.y, CAMERA_HOME.z], fov: 44, near: 0.1, far: 80 }}
      gl={{ antialias: true }}
      onPointerMissed={() => (document.body.style.cursor = '')}
    >
      <CameraRig still={p.still} />
      <Hall />
      <BigBoard board={p.board} />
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
            onOpen={p.onOpen}
            onVisit={p.onVisit}
          />
        )
      })}
    </Canvas>
  )
}

/** Gallery view: a slow drift and a little parallax with the pointer; wider lens on tall screens. */
function CameraRig({ still }: { still: boolean }) {
  const { camera, size } = useThree()
  const wide = useMemo(() => new Vector3(0, 2.3, -1.8), [])
  const tallLook = useMemo(() => new Vector3(0, 2.4, -1.2), [])
  useFrame(({ clock, pointer }) => {
    const cam = camera as PerspectiveCamera
    const aspect = size.width / size.height
    const tall = aspect < 1.1
    // On tall screens keep the whole line of brokers in view: about 56 degrees across.
    const fov = tall ? Math.round((2 * Math.atan(Math.tan((28 * Math.PI) / 180) / aspect) * 180) / Math.PI) : 44
    if (cam.fov !== fov) {
      cam.fov = fov
      cam.updateProjectionMatrix()
    }
    const t = clock.elapsedTime
    const dx = still ? 0 : Math.sin(t * 0.09) * (tall ? 0.3 : 0.7) + pointer.x * (tall ? 0.4 : 1.4)
    const dy = still ? 0 : pointer.y * 0.5
    const target = tall ? new Vector3(dx, 6.6 + dy, 17.5) : new Vector3(CAMERA_HOME.x + dx, CAMERA_HOME.y + dy, CAMERA_HOME.z)
    cam.position.lerp(target, still ? 1 : 0.04)
    cam.lookAt(tall ? tallLook : wide)
  })
  return null
}
