'use client'

// The hall is the team's model (public/models/trading-floor.glb): marble floor, trading
// posts, balconies with a ticker ribbon, the bell podium and the big boards. Scenery only.
//
// The model has about five thousand small parts. They are merged into one mesh per material
// when it loads, so the hall costs a few dozen draw calls instead of thousands.
import { useGLTF } from '@react-three/drei'
import { useEffect, useLayoutEffect, useMemo, useRef } from 'react'
import { BufferAttribute, type BufferGeometry, type InstancedMesh, type Material, type Mesh, type MeshStandardMaterial, Object3D } from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { slipSlots, STAGE_POSTS } from '@/lib/floor'

const MODEL = '/models/trading-floor.glb'

// Left out of the scene: the south wall and its two screens (the gallery looks in from there),
// the trading posts on the open floor where the bots stand (lib/floor STAGE_POSTS), and the
// model's still ticker panels (the live ribbon in Boards.tsx takes their place).
const STAGE = new RegExp(`^Trading[ _]post[ _](${STAGE_POSTS.map((i) => String(i + 1).padStart(2, '0')).join('|')})$`)
const HIDDEN_NODES = [/^South[ _]wall$/, STAGE, /^Screen[ _]mount[ _]5245$/, /^Screen[ _]mount[ _]5249$/]
const HIDDEN_MATERIALS = new Set(['Ticker display'])
const GLOWING = /^(Screen\d+|Warm light|Sky glass)$/

function hidden(o: Object3D): boolean {
  for (let a: Object3D | null = o; a; a = a.parent) if (HIDDEN_NODES.some((r) => r.test(a!.name))) return true
  return false
}

/** One merged geometry per material, in world space. */
function mergeByMaterial(scene: Object3D): { geometry: BufferGeometry; material: Material }[] {
  scene.updateMatrixWorld(true)
  const groups = new Map<Material, BufferGeometry[]>()
  scene.traverse((o) => {
    const mesh = o as Mesh
    if (!mesh.isMesh || hidden(mesh)) return
    const material = mesh.material as Material
    if (HIDDEN_MATERIALS.has(material.name)) return
    const g = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry.clone()
    for (const name of Object.keys(g.attributes)) if (name !== 'position' && name !== 'normal' && name !== 'uv') g.deleteAttribute(name)
    if (!g.attributes.normal) g.computeVertexNormals()
    if (!g.attributes.uv) g.setAttribute('uv', new BufferAttribute(new Float32Array(g.attributes.position!.count * 2), 2))
    g.applyMatrix4(mesh.matrixWorld)
    const list = groups.get(material)
    if (list) list.push(g)
    else groups.set(material, [g])
  })
  const out: { geometry: BufferGeometry; material: Material }[] = []
  for (const [material, list] of groups) {
    const geometry = mergeGeometries(list, false)
    for (const g of list) g.dispose()
    if (!geometry) continue
    // the model's metals expect an environment map; without one they would render black
    const std = material as MeshStandardMaterial
    if (std.isMeshStandardMaterial) {
      std.metalness = Math.min(std.metalness, 0.2)
      std.roughness = Math.max(std.roughness, 0.55)
    }
    out.push({ geometry, material })
  }
  return out
}

const dummy = new Object3D()

export function Hall() {
  const { scene } = useGLTF(MODEL)
  const parts = useMemo(() => mergeByMaterial(scene), [scene])
  useEffect(() => () => parts.forEach((p) => p.geometry.dispose()), [parts])
  return (
    <group>
      <color attach="background" args={['#e9e4d8']} />
      <hemisphereLight args={['#ffffff', '#b8ad98', 1.25]} />
      <ambientLight intensity={0.45} />
      <directionalLight
        position={[9, 22, 16]}
        intensity={2.1}
        color="#fff6e6"
        castShadow
        shadow-mapSize={[2048, 2048]}
        shadow-camera-left={-20}
        shadow-camera-right={20}
        shadow-camera-top={18}
        shadow-camera-bottom={-18}
        shadow-camera-far={60}
        shadow-bias={-0.0006}
      />
      {/* fill from the gallery side, so faces turned to the camera are never in the dark */}
      <directionalLight position={[-4, 9, 28]} intensity={0.9} color="#ffffff" />
      {parts.map((p) => {
        const glows = GLOWING.test(p.material.name)
        return <mesh key={p.material.uuid} geometry={p.geometry} material={p.material} castShadow={!glows} receiveShadow={!glows} />
      })}
      <Slips />
    </group>
  )
}
useGLTF.preload(MODEL)

/** Paper order slips dropped on the marble. */
function Slips() {
  const ref = useRef<InstancedMesh>(null)
  const spots = useMemo(() => slipSlots(120), [])
  useLayoutEffect(() => {
    spots.forEach((s, i) => {
      dummy.position.set(s.x, 0.09 + (i % 5) * 0.0005, s.z)
      dummy.rotation.set(-Math.PI / 2, 0, s.rot)
      dummy.updateMatrix()
      ref.current!.setMatrixAt(i, dummy.matrix)
    })
    ref.current!.instanceMatrix.needsUpdate = true
  }, [spots])
  return (
    <instancedMesh ref={ref} args={[undefined, undefined, spots.length]}>
      <planeGeometry args={[0.22, 0.14]} />
      <meshBasicMaterial color="#fbfaf5" />
    </instancedMesh>
  )
}
