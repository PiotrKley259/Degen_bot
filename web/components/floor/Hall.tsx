'use client'

// The hall, drawn for the two-ink print: paper floor with order slips, tall arched windows,
// pilasters, a vault with gilded ribs and a row of monitors. Scenery only.
import { useLayoutEffect, useMemo, useRef } from 'react'
import { DoubleSide, InstancedMesh, Object3D } from 'three'
import { slipSlots } from '@/lib/floor'

const dummy = new Object3D()

export function Hall() {
  return (
    <group>
      <color attach="background" args={['#efe4cd']} />
      <fog attach="fog" args={['#efe4cd', 24, 50]} />
      {/* plain white light: the print pass turns brightness into paper tones and hatching */}
      <hemisphereLight args={['#ffffff', '#b9a98a', 1.5]} />
      <ambientLight intensity={0.35} />
      <directionalLight
        position={[6, 14, 9]}
        intensity={2.3}
        color="#ffffff"
        castShadow
        shadow-mapSize={[1024, 1024]}
        shadow-camera-left={-15}
        shadow-camera-right={15}
        shadow-camera-top={12}
        shadow-camera-bottom={-12}
        shadow-bias={-0.0005}
      />

      {/* the floor, paper with order slips */}
      <mesh rotation-x={-Math.PI / 2} receiveShadow>
        <planeGeometry args={[40, 34]} />
        <meshStandardMaterial color="#e6dac2" roughness={1} />
      </mesh>

      {/* back and side walls */}
      <mesh position={[0, 6, -9.2]} receiveShadow>
        <planeGeometry args={[30, 12]} />
        <meshStandardMaterial color="#d8c8a8" roughness={1} />
      </mesh>
      {[-13.5, 13.5].map((x) => (
        <mesh key={x} position={[x, 6, 0]} rotation-y={x < 0 ? Math.PI / 2 : -Math.PI / 2}>
          <planeGeometry args={[34, 12]} />
          <meshStandardMaterial color="#d8c8a8" roughness={1} />
        </mesh>
      ))}

      {/* tall arched windows between the pilasters, as on the old exchange floors */}
      {[-13.45, 13.45].flatMap((x) => [-5.75, -1.25, 3.25].map((z) => <ArchWindow key={`${x}:${z}`} x={x} z={z} />))}

      {/* fluted pilasters along the side walls */}
      {[-12.4, 12.4].flatMap((x) =>
        [-8, -3.5, 1, 5.5].map((z) => (
          <group key={`${x}:${z}`} position={[x, 0, z]}>
            <mesh position={[0, 5.5, 0]} castShadow>
              <cylinderGeometry args={[0.45, 0.5, 11, 16]} />
              <meshStandardMaterial color="#f3ead8" roughness={1} />
            </mesh>
            <mesh position={[0, 0.25, 0]}>
              <boxGeometry args={[1.2, 0.5, 1.2]} />
              <meshStandardMaterial color="#efe4cd" roughness={1} />
            </mesh>
            <mesh position={[0, 10.9, 0]}>
              <boxGeometry args={[1.25, 0.4, 1.25]} />
              <meshStandardMaterial color="#f4a150" roughness={0.6} />
            </mesh>
          </group>
        )),
      )}

      {/* the vault, with gilded ribs */}
      <mesh position={[0, 11.5, -1.5]} rotation-z={Math.PI / 2}>
        <cylinderGeometry args={[13.5, 13.5, 22, 32, 1, true, 0, Math.PI]} />
        <meshStandardMaterial color="#e3d2b1" side={DoubleSide} roughness={1} />
      </mesh>
      {[-8.5, -4, 0.5, 5].map((z) => (
        <mesh key={z} position={[0, 11.5, z]}>
          <torusGeometry args={[13.3, 0.16, 6, 40, Math.PI]} />
          <meshStandardMaterial color="#f4a150" roughness={0.6} />
        </mesh>
      ))}
      <Monitors />
      <Slips />
    </group>
  )
}

/** A tall window with a round top and mullions, set into a side wall. */
function ArchWindow({ x, z }: { x: number; z: number }) {
  const inward = x < 0 ? 1 : -1
  return (
    <group position={[x, 0, z]} rotation-y={(inward * Math.PI) / 2}>
      <mesh position={[0, 5.2, 0.01]}>
        <planeGeometry args={[2.6, 6]} />
        <meshBasicMaterial color="#fffdf6" />
      </mesh>
      <mesh position={[0, 8.2, 0.01]}>
        <circleGeometry args={[1.3, 24, 0, Math.PI]} />
        <meshBasicMaterial color="#fffdf6" />
      </mesh>
      {[-0.65, 0, 0.65].map((dx) => (
        <mesh key={dx} position={[dx, 5.8, 0.05]}>
          <boxGeometry args={[0.07, 7.2, 0.06]} />
          <meshStandardMaterial color="#1b1612" />
        </mesh>
      ))}
      {[3.6, 5.2, 6.8].map((y) => (
        <mesh key={y} position={[0, y, 0.05]}>
          <boxGeometry args={[2.6, 0.07, 0.06]} />
          <meshStandardMaterial color="#1b1612" />
        </mesh>
      ))}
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
      <meshBasicMaterial color="#0d0d0d" />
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
      <meshBasicMaterial color="#fffdf6" />
    </instancedMesh>
  )
}
