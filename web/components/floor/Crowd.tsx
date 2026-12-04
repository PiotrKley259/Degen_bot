'use client'

// The anonymous crowd: people in dark suits standing around the hall, whole from shoes to head.
// They do not move or react. Decoration only: no names, no numbers, no clicks.
import { useLayoutEffect, useRef } from 'react'
import { Color, type InstancedMesh, Object3D } from 'three'
import type { crowdSlots } from '@/lib/floor'

const dummy = new Object3D()
const tint = new Color()
type Spot = ReturnType<typeof crowdSlots>[number]

const SUITS = ['#27324a', '#3b4250', '#59606c', '#1f2937', '#4a5568']
const FACES = ['#e8c39e', '#c99a6b', '#f0d2b4', '#8a5a3a', '#d9a977']
/** A little smaller than the brokers, so the bots stay the stars. */
const SIZE = 1.12

export function Crowd({ spots }: { spots: Spot[] }) {
  const legs = useRef<InstancedMesh>(null)
  const shoes = useRef<InstancedMesh>(null)
  const bodies = useRef<InstancedMesh>(null)
  const heads = useRef<InstancedMesh>(null)

  useLayoutEffect(() => {
    spots.forEach((s, i) => {
      const k = s.scale * SIZE
      const sin = Math.sin(s.turn)
      const cos = Math.cos(s.turn)
      dummy.rotation.set(0, s.turn, 0)
      dummy.scale.setScalar(k)
      // two legs and two shoes, either side of the body's centre line
      for (const side of [0, 1]) {
        const off = (side ? 0.11 : -0.11) * k
        dummy.position.set(s.x + cos * off, 0.44 * k, s.z - sin * off)
        dummy.updateMatrix()
        legs.current!.setMatrixAt(i * 2 + side, dummy.matrix)
        dummy.position.set(s.x + cos * off + sin * 0.05 * k, 0.05 * k, s.z - sin * off + cos * 0.05 * k)
        dummy.updateMatrix()
        shoes.current!.setMatrixAt(i * 2 + side, dummy.matrix)
        legs.current!.setColorAt(i * 2 + side, tint.set(SUITS[s.tone % SUITS.length]!).multiplyScalar(0.8))
      }
      dummy.position.set(s.x, 1.12 * k, s.z)
      dummy.updateMatrix()
      bodies.current!.setMatrixAt(i, dummy.matrix)
      bodies.current!.setColorAt(i, tint.set(SUITS[s.tone % SUITS.length]!))
      dummy.position.set(s.x, 1.66 * k, s.z)
      dummy.updateMatrix()
      heads.current!.setMatrixAt(i, dummy.matrix)
      heads.current!.setColorAt(i, tint.set(FACES[(s.tone * 3 + i) % FACES.length]!))
    })
    for (const m of [legs, shoes, bodies, heads]) {
      m.current!.instanceMatrix.needsUpdate = true
      if (m.current!.instanceColor) m.current!.instanceColor.needsUpdate = true
    }
  }, [spots])

  // keyed by count: an instanced mesh cannot grow after it is made
  return (
    <group key={spots.length}>
      <instancedMesh ref={legs} args={[undefined, undefined, spots.length * 2]} castShadow>
        <capsuleGeometry args={[0.085, 0.62, 4, 8]} />
        <meshStandardMaterial roughness={0.9} />
      </instancedMesh>
      <instancedMesh ref={shoes} args={[undefined, undefined, spots.length * 2]}>
        <boxGeometry args={[0.15, 0.09, 0.3]} />
        <meshStandardMaterial color="#14161b" roughness={0.5} />
      </instancedMesh>
      <instancedMesh ref={bodies} args={[undefined, undefined, spots.length]} castShadow>
        <capsuleGeometry args={[0.25, 0.36, 4, 12]} />
        <meshStandardMaterial roughness={0.9} />
      </instancedMesh>
      <instancedMesh ref={heads} args={[undefined, undefined, spots.length]} castShadow>
        <sphereGeometry args={[0.18, 14, 12]} />
        <meshStandardMaterial roughness={0.8} />
      </instancedMesh>
    </group>
  )
}
