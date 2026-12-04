'use client'

// Running gags, one per persona. Each broker renders <Gag> in four places
// (head, body, hand, feet); each place draws only what belongs there.
//   train      Chad: headband, a protein shaker, a toy train circling his feet
//   knife      Kevin: messy hair, a plaster, and a knife that keeps falling in front of him
//   ath        Tina: a bob, glasses, smug eyelids, a raised eyebrow, a cup of tea
//   moon       Moon Mommy: a bun, pearls, a bowl of steaming soup
//   martingale Dave: a gambler's visor, pockets turned out, dice he keeps tossing
import { useFrame } from '@react-three/fiber'
import { useRef } from 'react'
import { Group, Mesh, MeshStandardMaterial } from 'three'

/** Where the left hand is when the arm holds something in front (see Broker3D's arm pose). */
export const HAND_FRONT: [number, number, number] = [-0.23, 1.04, 0.46]

type Place = { head?: boolean; body?: boolean; hand?: boolean; feet?: boolean }
type Props = Place & { persona: string; still: boolean; phase: number; hair?: string; skin?: string }

export function Gag(p: Props) {
  if (p.head) return <HeadGag persona={p.persona} hair={p.hair ?? '#333'} skin={p.skin ?? '#e0ac69'} />
  if (p.hand) {
    if (p.persona === 'train') return <Shaker />
    if (p.persona === 'ath') return <Teacup />
    return null
  }
  if (p.body) {
    if (p.persona === 'moon') return <Soup still={p.still} />
    if (p.persona === 'martingale') return <Dice still={p.still} phase={p.phase} />
    return null
  }
  if (p.feet) {
    if (p.persona === 'train') return <ToyTrain still={p.still} phase={p.phase} />
    if (p.persona === 'knife') return <FallingKnife still={p.still} phase={p.phase} />
  }
  return null
}

function HeadGag({ persona, hair, skin }: { persona: string; hair: string; skin: string }) {
  const hairMat = <meshStandardMaterial color={hair} roughness={0.85} />
  // Accessories were drawn for a head of radius 0.2; the bobblehead is 0.27.
  const S = 1.35
  switch (persona) {
    case 'train':
      return (
        <group scale={S}>
          <mesh position={[0, 0.15, -0.01]} scale={[1, 0.45, 1]}>
            <sphereGeometry args={[0.19, 16, 10]} />
            {hairMat}
          </mesh>
          <mesh position={[0, 0.1, 0]} rotation-x={Math.PI / 2 - 0.12}>
            <torusGeometry args={[0.198, 0.025, 8, 28]} />
            <meshStandardMaterial color="#ef4444" />
          </mesh>
        </group>
      )
    case 'knife':
      return (
        <group scale={S}>
          {[
            [-0.08, 0.17, 0],
            [0.06, 0.18, 0.03],
            [0, 0.19, -0.06],
            [0.12, 0.14, -0.02],
            [-0.13, 0.12, -0.04],
          ].map((q, i) => (
            <mesh key={i} position={q as [number, number, number]}>
              <sphereGeometry args={[0.08, 10, 8]} />
              {hairMat}
            </mesh>
          ))}
          <mesh position={[0.11, -0.06, 0.165]} rotation-z={0.5}>
            <boxGeometry args={[0.08, 0.03, 0.01]} />
            <meshStandardMaterial color="#f5d0a9" />
          </mesh>
          <mesh position={[-0.18, 0.08, 0.08]} scale={[0.6, 1, 0.6]}>
            <sphereGeometry args={[0.03, 8, 8]} />
            <meshStandardMaterial color="#7dd3fc" emissive="#7dd3fc" emissiveIntensity={0.3} />
          </mesh>
        </group>
      )
    case 'ath':
      return (
        <group>
          <group scale={S}>
            <mesh position={[0, 0.04, -0.03]} scale={[1.12, 1.05, 1.08]}>
              <sphereGeometry args={[0.2, 18, 14, 0, Math.PI * 2, 0, Math.PI * 0.6]} />
              {hairMat}
            </mesh>
          </group>
          {/* smug: heavy eyelids over the googly eyes, one eyebrow up */}
          {[-0.1, 0.1].map((x) => (
            <mesh key={x} position={[x, 0.06, 0.22]} rotation-x={-0.5}>
              <sphereGeometry args={[0.08, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2]} />
              <meshStandardMaterial color={skin} roughness={0.65} />
            </mesh>
          ))}
          <mesh position={[0.1, 0.17, 0.25]} rotation-z={0.35}>
            <boxGeometry args={[0.1, 0.018, 0.02]} />
            <meshStandardMaterial color={hair} />
          </mesh>
          {[-0.1, 0.1].map((x) => (
            <mesh key={`g${x}`} position={[x, 0.06, 0.3]}>
              <torusGeometry args={[0.082, 0.01, 6, 20]} />
              <meshStandardMaterial color="#111" />
            </mesh>
          ))}
          <mesh position={[0, 0.065, 0.31]}>
            <boxGeometry args={[0.04, 0.01, 0.01]} />
            <meshStandardMaterial color="#111" />
          </mesh>
        </group>
      )
    case 'moon':
      return (
        <group scale={S}>
          <mesh position={[0, 0.07, -0.02]} scale={[1.06, 0.9, 1.06]}>
            <sphereGeometry args={[0.2, 18, 14, 0, Math.PI * 2, 0, Math.PI * 0.55]} />
            {hairMat}
          </mesh>
          <mesh position={[0, 0.22, -0.1]}>
            <sphereGeometry args={[0.09, 14, 12]} />
            {hairMat}
          </mesh>
          {Array.from({ length: 9 }, (_, i) => {
            const a = (-70 + i * (140 / 8)) * (Math.PI / 180)
            return (
              <mesh key={i} position={[Math.sin(a) * 0.15, -0.2 - Math.cos(a) * 0.02, Math.cos(a) * 0.15]}>
                <sphereGeometry args={[0.022, 8, 8]} />
                <meshStandardMaterial color="#fffaf0" roughness={0.2} />
              </mesh>
            )
          })}
        </group>
      )
    case 'martingale':
      return (
        <group scale={S}>
          <mesh position={[0, 0.12, -0.02]} scale={[1, 0.5, 1]}>
            <sphereGeometry args={[0.19, 16, 10]} />
            {hairMat}
          </mesh>
          <mesh position={[0, 0.1, 0]} rotation-x={Math.PI / 2 - 0.1}>
            <torusGeometry args={[0.2, 0.018, 6, 28]} />
            <meshStandardMaterial color="#14532d" />
          </mesh>
          <mesh position={[0, 0.1, 0.17]} rotation-x={0.35}>
            <cylinderGeometry args={[0.2, 0.2, 0.012, 24, 1, false, -Math.PI / 2, Math.PI]} />
            <meshStandardMaterial color="#22c55e" transparent opacity={0.75} emissive="#22c55e" emissiveIntensity={0.2} />
          </mesh>
        </group>
      )
    default:
      return (
        <mesh position={[0, 0.1, -0.02]} scale={[1.04, 0.8, 1.04]}>
          <sphereGeometry args={[0.27, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.5]} />
          {hairMat}
        </mesh>
      )
  }
}

function Shaker() {
  return (
    <group position={[0, -0.68, 0.02]}>
      <mesh>
        <cylinderGeometry args={[0.055, 0.05, 0.2, 14]} />
        <meshStandardMaterial color="#e5e7eb" roughness={0.3} />
      </mesh>
      <mesh position={[0, 0.12, 0]}>
        <cylinderGeometry args={[0.04, 0.055, 0.05, 14]} />
        <meshStandardMaterial color="#111827" />
      </mesh>
    </group>
  )
}

function Teacup() {
  return (
    <group position={[0, -0.64, 0.03]}>
      <mesh>
        <cylinderGeometry args={[0.06, 0.045, 0.07, 16]} />
        <meshStandardMaterial color="#fafafa" roughness={0.2} />
      </mesh>
      <mesh position={[0.065, 0, 0]} rotation-z={Math.PI / 2}>
        <torusGeometry args={[0.022, 0.007, 6, 12]} />
        <meshStandardMaterial color="#fafafa" />
      </mesh>
      <mesh position={[0, -0.04, 0]}>
        <cylinderGeometry args={[0.09, 0.09, 0.01, 18]} />
        <meshStandardMaterial color="#fafafa" />
      </mesh>
    </group>
  )
}

function Soup({ still }: { still: boolean }) {
  const steam = useRef<Group>(null)
  useFrame(({ clock }) => {
    if (still || !steam.current) return
    steam.current.children.forEach((c, i) => {
      const k = (clock.elapsedTime * 0.5 + i / 3) % 1
      c.position.set(Math.sin(k * 6 + i) * 0.04, 0.1 + k * 0.5, 0)
      c.scale.setScalar(0.5 + k)
      ;((c as Mesh).material as MeshStandardMaterial).opacity = 0.55 * (1 - k)
    })
  })
  return (
    <group position={HAND_FRONT}>
      <mesh position={[0, 0.02, 0]}>
        <sphereGeometry args={[0.12, 18, 10, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2]} />
        <meshStandardMaterial color="#fde68a" side={2} roughness={0.4} />
      </mesh>
      <mesh position={[0, 0.015, 0]} rotation-x={-Math.PI / 2}>
        <circleGeometry args={[0.11, 18]} />
        <meshStandardMaterial color="#ea580c" roughness={0.5} />
      </mesh>
      <mesh position={[0.06, 0.1, 0]} rotation-z={-0.5}>
        <cylinderGeometry args={[0.012, 0.012, 0.22, 6]} />
        <meshStandardMaterial color="#9ca3af" metalness={0.7} roughness={0.3} />
      </mesh>
      <group ref={steam}>
        {[0, 1, 2].map((i) => (
          <mesh key={i}>
            <sphereGeometry args={[0.05, 10, 8]} />
            <meshStandardMaterial color="#ffffff" transparent opacity={0.4} depthWrite={false} />
          </mesh>
        ))}
      </group>
    </group>
  )
}

function Dice({ still, phase }: { still: boolean; phase: number }) {
  const dice = useRef<Group>(null)
  useFrame(({ clock }) => {
    if (!dice.current) return
    dice.current.children.forEach((c, i) => {
      const k = still ? 0 : ((clock.elapsedTime + phase) / 1.5 + i * 0.12) % 1
      c.position.set(i * 0.09 - 0.04, k * (1 - k) * 3.2, 0)
      c.rotation.set(k * 9 + i, k * 7, 0)
    })
  })
  return (
    <group>
      <group ref={dice} position={HAND_FRONT}>
        {[0, 1].map((i) => (
          <mesh key={i} castShadow>
            <boxGeometry args={[0.08, 0.08, 0.08]} />
            <meshStandardMaterial color="#fafafa" roughness={0.3} />
          </mesh>
        ))}
      </group>
      {/* pockets turned out */}
      {[-0.3, 0.3].map((x) => (
        <mesh key={x} position={[x, 0.78, 0.12]} rotation-z={x < 0 ? -0.3 : 0.3}>
          <boxGeometry args={[0.1, 0.13, 0.02]} />
          <meshStandardMaterial color="#f8fafc" roughness={0.9} />
        </mesh>
      ))}
    </group>
  )
}

function ToyTrain({ still, phase }: { still: boolean; phase: number }) {
  const cars = useRef<Group>(null)
  useFrame(({ clock }) => {
    if (!cars.current) return
    const a0 = still ? 0.6 : clock.elapsedTime * 1.3 + phase
    cars.current.children.forEach((c, i) => {
      const a = a0 - i * 0.5
      c.position.set(Math.sin(a) * 0.66, 0.06, Math.cos(a) * 0.66)
      c.rotation.y = a
    })
  })
  const colors = ['#dc2626', '#a3e635', '#38bdf8']
  return (
    <group ref={cars}>
      {colors.map((col, i) => (
        <group key={col}>
          <mesh castShadow>
            <boxGeometry args={[0.2, 0.1, 0.11]} />
            <meshStandardMaterial color={col} roughness={0.4} />
          </mesh>
          {i === 0 && (
            <mesh position={[0.05, 0.09, 0]}>
              <cylinderGeometry args={[0.025, 0.03, 0.08, 8]} />
              <meshStandardMaterial color="#111" />
            </mesh>
          )}
        </group>
      ))}
    </group>
  )
}

function FallingKnife({ still, phase }: { still: boolean; phase: number }) {
  const knife = useRef<Group>(null)
  useFrame(({ clock }) => {
    const g = knife.current
    if (!g) return
    if (still) {
      g.position.y = 0.17
      g.visible = true
      return
    }
    const k = (clock.elapsedTime + phase) % 7
    if (k < 0.15 || k > 3.6) {
      g.visible = false
      return
    }
    g.visible = true
    const fall = Math.min(1, (k - 0.15) / 0.6)
    g.position.y = 3.2 - (3.2 - 0.17) * fall * fall
    g.rotation.z = fall < 1 ? Math.sin(k * 25) * 0.3 : 0.08
  })
  return (
    <group ref={knife} position={[0.2, 0.17, 0.42]}>
      <mesh position={[0, 0, 0]}>
        <boxGeometry args={[0.05, 0.3, 0.008]} />
        <meshStandardMaterial color="#e5e7eb" metalness={0.9} roughness={0.15} />
      </mesh>
      <mesh position={[0, 0.21, 0]}>
        <boxGeometry args={[0.055, 0.13, 0.035]} />
        <meshStandardMaterial color="#4a2c17" roughness={0.6} />
      </mesh>
    </group>
  )
}
