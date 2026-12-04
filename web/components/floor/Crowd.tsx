'use client'

// The anonymous crowd behind the real brokers: dim silhouettes that bob a
// little. Decoration only: no names, no numbers, no clicks.
import { useFrame } from '@react-three/fiber'
import { useLayoutEffect, useRef } from 'react'
import { InstancedMesh, Object3D } from 'three'
import type { crowdSlots } from '@/lib/floor'
import { FIGURE } from './Broker3D'

const dummy = new Object3D()
type Spot = ReturnType<typeof crowdSlots>[number]

export function Crowd({ spots, still }: { spots: Spot[]; still: boolean }) {
  const bodies = useRef<InstancedMesh>(null)
  const heads = useRef<InstancedMesh>(null)
  const legs = useRef<InstancedMesh>(null)

  const place = (t: number) => {
    spots.forEach((s, i) => {
      const bob = still ? 0 : Math.max(0, Math.sin(t * 1.3 + s.phase)) * 0.05
      const turn = Math.atan2(-s.x, 15 - s.z)
      dummy.rotation.set(0, turn, 0)
      const k = s.scale * FIGURE
      dummy.scale.setScalar(k)
      dummy.position.set(s.x, 0.42 * k + bob, s.z)
      dummy.updateMatrix()
      legs.current!.setMatrixAt(i, dummy.matrix)
      dummy.position.set(s.x, 1.05 * k + bob, s.z)
      dummy.updateMatrix()
      bodies.current!.setMatrixAt(i, dummy.matrix)
      dummy.position.set(s.x, 1.62 * k + bob, s.z)
      dummy.updateMatrix()
      heads.current!.setMatrixAt(i, dummy.matrix)
    })
    for (const m of [bodies, heads, legs]) m.current!.instanceMatrix.needsUpdate = true
  }
  useLayoutEffect(() => place(0))
  useFrame(({ clock }) => {
    if (!still) place(clock.elapsedTime)
  })
  return (
    <group>
      <instancedMesh ref={legs} args={[undefined, undefined, spots.length]} castShadow>
        <capsuleGeometry args={[0.2, 0.42, 4, 10]} />
        <meshStandardMaterial color="#1a1d22" roughness={0.95} />
      </instancedMesh>
      <instancedMesh ref={bodies} args={[undefined, undefined, spots.length]} castShadow>
        <capsuleGeometry args={[0.29, 0.42, 4, 12]} />
        <meshStandardMaterial color="#252a31" roughness={0.9} />
      </instancedMesh>
      <instancedMesh ref={heads} args={[undefined, undefined, spots.length]} castShadow>
        <sphereGeometry args={[0.19, 16, 12]} />
        <meshStandardMaterial color="#2c3038" roughness={0.9} />
      </instancedMesh>
    </group>
  )
}
