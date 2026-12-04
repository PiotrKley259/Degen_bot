'use client'

// The desk computer as a model: a beige tube monitor with its tapering back, a stand, a keyboard
// and their shadows on the desk. The camera looks straight at the screen through a fixed window
// (lib/desk.ts), so the page content laid over the glass stays exactly in place while the eye
// drifts with the pointer and with the scroll, which is what makes the case read as solid.
import { RoundedBox } from '@react-three/drei'
import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { useEffect, useLayoutEffect, useMemo, useRef, type RefObject } from 'react'
import * as THREE from 'three'
import { BEZEL, EYE, eyeFor, FRAME, GLASS } from '@/lib/desk'

const PLASTIC = '#d9d0b8'
const PLASTIC_DARK = '#b7ad92'
const KEY = '#f1ebdb'

/** The eye: an off-axis camera that keeps the screen plane fixed in the picture. */
function Eye({ aim, still }: { aim: RefObject<{ x: number; y: number }>; still: boolean }) {
  const camera = useThree((s) => s.camera)
  const invalidate = useThree((s) => s.invalidate)
  const eye = useRef({ x: EYE.x, y: EYE.y })
  useFrame(() => {
    const to = still ? { x: EYE.x, y: EYE.y } : aim.current
    const dx = to.x - eye.current.x
    const dy = to.y - eye.current.y
    eye.current.x += dx * 0.1
    eye.current.y += dy * 0.1
    const { x, y } = eye.current
    const near = 1
    const k = near / EYE.distance
    camera.position.set(x, y, EYE.distance)
    camera.rotation.set(0, 0, 0)
    camera.updateMatrixWorld()
    camera.projectionMatrix.makePerspective((-FRAME.width / 2 - x) * k, (FRAME.width / 2 - x) * k, (FRAME.top - y) * k, (FRAME.bottom - y) * k, near, 200)
    camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert()
    if (Math.abs(dx) + Math.abs(dy) > 0.002) invalidate()
  })
  return null
}

/** The keys: five rows on the sloping top of the keyboard. */
function Keys() {
  const ref = useRef<THREE.InstancedMesh>(null)
  const spots = useMemo(() => {
    const out: [number, number, number][] = [] // x, z, width
    const pitch = 0.52
    for (let row = 0; row < 5; row++) {
      const z = -0.95 + row * 0.47
      if (row === 4) {
        out.push([-3.35, z, 0.9], [-2.3, z, 0.9], [0, z, 3.4], [2.3, z, 0.9], [3.35, z, 0.9])
        continue
      }
      for (let i = 0; i < 15; i++) out.push([(i - 7) * pitch + (row % 2 ? 0.08 : 0), z, 0.42])
    }
    return out
  }, [])
  useLayoutEffect(() => {
    const m = new THREE.Matrix4()
    spots.forEach(([x, z, w], i) => {
      m.compose(new THREE.Vector3(x, 0.3, z), new THREE.Quaternion(), new THREE.Vector3(w / 0.42, 1, 1))
      ref.current!.setMatrixAt(i, m)
    })
    ref.current!.instanceMatrix.needsUpdate = true
  }, [spots])
  return (
    <instancedMesh ref={ref} args={[undefined, undefined, spots.length]} castShadow>
      <boxGeometry args={[0.42, 0.16, 0.36]} />
      <meshStandardMaterial color={KEY} roughness={0.55} />
    </instancedMesh>
  )
}

/** The back of the tube: a box that narrows away from the screen, its top almost level. */
const BACK = {
  front: { z: -1.3, half: (BEZEL.width - 0.5) / 2, bottom: BEZEL.bottom + 0.25, top: BEZEL.bottom + BEZEL.height - 0.25 },
  rear: { z: -7.9, half: 3.1, bottom: BEZEL.bottom + 1.9, top: BEZEL.bottom + BEZEL.height - 0.75 },
}

function backGeometry() {
  const { front: f, rear: r } = BACK
  const corner = (e: typeof f, sx: number, top: boolean) => [sx * e.half, top ? e.top : e.bottom, e.z] as const
  const quad = (a: readonly number[], b: readonly number[], c: readonly number[], d: readonly number[]) => [...a, ...b, ...c, ...a, ...c, ...d]
  const [flt, frt, flb, frb] = [corner(f, -1, true), corner(f, 1, true), corner(f, -1, false), corner(f, 1, false)]
  const [rlt, rrt, rlb, rrb] = [corner(r, -1, true), corner(r, 1, true), corner(r, -1, false), corner(r, 1, false)]
  const g = new THREE.BufferGeometry()
  g.setAttribute(
    'position',
    new THREE.Float32BufferAttribute(
      [
        ...quad(flt, frt, rrt, rlt), // top
        ...quad(frt, frb, rrb, rrt), // right
        ...quad(flb, flt, rlt, rlb), // left
        ...quad(frb, flb, rlb, rrb), // bottom
        ...quad(rrt, rrb, rlb, rlt), // rear
      ],
      3,
    ),
  )
  g.computeVertexNormals()
  return g
}

function Computer() {
  const back = useMemo(backGeometry, [])
  useEffect(() => () => back.dispose(), [back])
  const middle = BEZEL.bottom + BEZEL.height / 2
  // the air slits across the top of the case, following its slope
  const slope = (BACK.rear.top - BACK.front.top) / (BACK.rear.z - BACK.front.z)
  const slits = [0.22, 0.34, 0.46, 0.58, 0.7].map((t) => {
    const z = BACK.front.z + (BACK.rear.z - BACK.front.z) * t
    const half = BACK.front.half + (BACK.rear.half - BACK.front.half) * t
    return { z, y: BACK.front.top + (z - BACK.front.z) * slope + 0.012, width: half * 1.5 }
  })
  return (
    <group>
      {/* the front of the case, its face on the plane of the screen */}
      <RoundedBox args={[BEZEL.width, BEZEL.height, 1.3]} radius={0.32} smoothness={5} position={[0, middle, -0.65]} castShadow>
        <meshStandardMaterial color={PLASTIC} roughness={0.62} />
      </RoundedBox>
      {/* the dark surround of the glass */}
      <RoundedBox args={[GLASS.width + 0.42, GLASS.height + 0.42, 0.3]} radius={0.14} smoothness={3} position={[0, GLASS.bottom + GLASS.height / 2, -0.14]}>
        <meshStandardMaterial color="#1b1b19" roughness={0.4} />
      </RoundedBox>
      <mesh geometry={back} castShadow>
        <meshStandardMaterial color={PLASTIC_DARK} roughness={0.7} side={THREE.DoubleSide} />
      </mesh>
      {slits.map((s) => (
        <mesh key={s.z} position={[0, s.y, s.z]} rotation={[Math.atan(slope) * -1, 0, 0]}>
          <boxGeometry args={[s.width, 0.02, 0.22]} />
          <meshStandardMaterial color="#4a4435" roughness={0.9} />
        </mesh>
      ))}
      {/* the light and the switch on the chin */}
      <mesh position={[3.55, BEZEL.bottom + 0.6, 0.02]}>
        <sphereGeometry args={[0.11, 16, 12]} />
        <meshStandardMaterial color="#3ddc6a" emissive="#3ddc6a" emissiveIntensity={1.4} />
      </mesh>
      <RoundedBox args={[0.62, 0.3, 0.2]} radius={0.06} position={[4.25, BEZEL.bottom + 0.6, -0.04]}>
        <meshStandardMaterial color={PLASTIC_DARK} roughness={0.5} />
      </RoundedBox>
      {/* the stand */}
      <mesh position={[0, 0.62, -2.6]} castShadow>
        <cylinderGeometry args={[1.5, 1.9, 0.9, 32]} />
        <meshStandardMaterial color={PLASTIC_DARK} roughness={0.7} />
      </mesh>
      <mesh position={[0, 0.16, -2.4]} castShadow>
        <cylinderGeometry args={[3.0, 3.2, 0.32, 48]} />
        <meshStandardMaterial color={PLASTIC} roughness={0.65} />
      </mesh>
      {/* the keyboard, its back edge a little higher */}
      <group position={[0, 0.12, 3.45]} rotation={[0.1, 0, 0]}>
        <RoundedBox args={[8.5, 0.42, 2.75]} radius={0.12} smoothness={3} castShadow>
          <meshStandardMaterial color={PLASTIC} roughness={0.62} />
        </RoundedBox>
        <Keys />
      </group>
      {/* the desk takes the shadows; the wood itself is the page behind the picture */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0, -1]} receiveShadow>
        <planeGeometry args={[60, 40]} />
        <shadowMaterial transparent opacity={0.42} />
      </mesh>
    </group>
  )
}

/** Tells the page once the first picture is on screen, so the drawn stand-in can go. */
function Ready({ onReady }: { onReady: () => void }) {
  const told = useRef(false)
  useFrame(() => {
    if (told.current) return
    told.current = true
    onReady()
  })
  return null
}

export default function Monitor3D({ host, still, onReady }: { host: RefObject<HTMLDivElement | null>; still: boolean; onReady: () => void }) {
  const aim = useRef({ x: EYE.x, y: EYE.y })
  const redraw = useRef<() => void>(() => {})
  // the eye follows the pointer sideways and the scroll up and down: scrolling down to the desk
  // is lowering your head, so you see less of the top of the case
  useEffect(() => {
    if (still) return
    let pointer = 0
    const update = () => {
      const box = host.current?.getBoundingClientRect()
      const drop = box ? (box.top + box.height / 2 - window.innerHeight / 2) / window.innerHeight : 0
      aim.current = eyeFor(pointer, drop)
      redraw.current()
    }
    const onMove = (e: PointerEvent) => {
      if (e.pointerType === 'touch') return
      pointer = (e.clientX / window.innerWidth) * 2 - 1
      update()
    }
    update()
    window.addEventListener('pointermove', onMove, { passive: true })
    window.addEventListener('scroll', update, { passive: true })
    window.addEventListener('resize', update)
    return () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('scroll', update)
      window.removeEventListener('resize', update)
    }
  }, [host, still])
  return (
    <Canvas
      aria-hidden
      className="!absolute inset-0 !pointer-events-none"
      shadows
      flat
      frameloop="demand"
      dpr={[1, 2]}
      gl={{ alpha: true, antialias: true, powerPreference: 'low-power' }}
      onCreated={({ invalidate }) => {
        redraw.current = () => invalidate()
      }}
    >
      <Eye aim={aim} still={still} />
      <Ready onReady={onReady} />
      <ambientLight intensity={0.75} />
      <hemisphereLight args={['#ffffff', '#8a6a48', 0.55]} />
      <directionalLight
        position={[-7, 16, 13]}
        intensity={2.3}
        castShadow
        shadow-mapSize={[1024, 1024]}
        shadow-camera-left={-12}
        shadow-camera-right={12}
        shadow-camera-top={12}
        shadow-camera-bottom={-12}
        shadow-camera-near={1}
        shadow-camera-far={60}
        shadow-bias={-0.0006}
      />
      <Computer />
    </Canvas>
  )
}
