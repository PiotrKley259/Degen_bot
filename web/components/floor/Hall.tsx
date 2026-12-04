'use client'

// The hall: polished floor, pillars, vaulted ceiling with monitors, lights and
// paper order slips. Scenery only.
import { useLayoutEffect, useMemo, useRef } from 'react'
import { DoubleSide, InstancedMesh, Object3D } from 'three'
import { slipSlots } from '@/lib/floor'

const dummy = new Object3D()

export function Hall() {
  return (
    <group>
      <color attach="background" args={['#07080b']} />
      <fog attach="fog" args={['#0a0b0f', 22, 46]} />
      <hemisphereLight args={['#ffe6c4', '#2a2016', 1.1]} />
      <ambientLight intensity={0.25} />
      {/* warm hall lights under the vault */}
      {[-7, 0, 7].map((x) => (
        <pointLight key={x} position={[x, 9.5, 1]} color="#ffd9a0" intensity={60} distance={22} decay={2} />
      ))}
      <directionalLight
        position={[6, 14, 9]}
        intensity={2.2}
        color="#fff1dc"
        castShadow
        shadow-mapSize={[1024, 1024]}
        shadow-camera-left={-15}
        shadow-camera-right={15}
        shadow-camera-top={12}
        shadow-camera-bottom={-12}
        shadow-bias={-0.0005}
      />

      {/* polished dark wood floor, with faint neon lines */}
      <mesh rotation-x={-Math.PI / 2} receiveShadow>
        <planeGeometry args={[40, 34]} />
        <meshStandardMaterial color="#3a2b1d" roughness={0.42} metalness={0.12} />
      </mesh>
      <gridHelper args={[40, 32, '#2c4a3a', '#1b2a22']} position={[0, 0.004, 0]} />

      {/* back and side walls */}
      <mesh position={[0, 6, -9.2]} receiveShadow>
        <planeGeometry args={[30, 12]} />
        <meshStandardMaterial color="#2a2d35" roughness={0.9} />
      </mesh>
      {[-13.5, 13.5].map((x) => (
        <mesh key={x} position={[x, 6, 0]} rotation-y={x < 0 ? Math.PI / 2 : -Math.PI / 2}>
          <planeGeometry args={[34, 12]} />
          <meshStandardMaterial color="#24272e" roughness={0.9} />
        </mesh>
      ))}

      {/* pillars along the side walls and the back */}
      {[-12.4, 12.4].flatMap((x) =>
        [-8, -3.5, 1, 5.5].map((z) => (
          <mesh key={`${x}:${z}`} position={[x, 5.5, z]} castShadow>
            <cylinderGeometry args={[0.45, 0.55, 11, 20]} />
            <meshStandardMaterial color="#5b5145" roughness={0.6} />
          </mesh>
        )),
      )}

      {/* vaulted ceiling with rows of small monitors */}
      <mesh position={[0, 11.5, -1.5]} rotation-z={Math.PI / 2}>
        <cylinderGeometry args={[13.5, 13.5, 22, 32, 1, true, 0, Math.PI]} />
        <meshStandardMaterial color="#1a1c22" side={DoubleSide} roughness={1} />
      </mesh>
      <Monitors />
      <Slips />
    </group>
  )
}

function Monitors() {
  const ref = useRef<InstancedMesh>(null)
  const spots = useMemo(() => {
    const out: [number, number, number][] = []
    for (let row = 0; row < 2; row++) for (let i = 0; i < 18; i++) out.push([-11.9 + i * 1.4, 10.4 + row * 0.75, -9.05])
    return out
  }, [])
  useLayoutEffect(() => {
    spots.forEach((p, i) => {
      dummy.position.set(...p)
      dummy.rotation.set(0, 0, 0)
      dummy.updateMatrix()
      ref.current!.setMatrixAt(i, dummy.matrix)
    })
    ref.current!.instanceMatrix.needsUpdate = true
  }, [spots])
  return (
    <instancedMesh ref={ref} args={[undefined, undefined, spots.length]}>
      <boxGeometry args={[1.2, 0.6, 0.05]} />
      <meshStandardMaterial color="#0b1a24" emissive="#2b8fbf" emissiveIntensity={0.8} />
    </instancedMesh>
  )
}

function Slips() {
  const ref = useRef<InstancedMesh>(null)
  const spots = useMemo(() => slipSlots(170), [])
  useLayoutEffect(() => {
    spots.forEach((s, i) => {
      dummy.position.set(s.x, 0.006 + (i % 5) * 0.0004, s.z)
      dummy.rotation.set(-Math.PI / 2, 0, s.rot)
      dummy.updateMatrix()
      ref.current!.setMatrixAt(i, dummy.matrix)
    })
    ref.current!.instanceMatrix.needsUpdate = true
  }, [spots])
  return (
    <instancedMesh ref={ref} args={[undefined, undefined, spots.length]} receiveShadow>
      <planeGeometry args={[0.2, 0.13]} />
      <meshStandardMaterial color="#e9e4d6" roughness={0.9} />
    </instancedMesh>
  )
}
