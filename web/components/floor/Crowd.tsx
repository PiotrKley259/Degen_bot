'use client'

// The anonymous crowd: the same businessmen as the bots, in muted suits, whole from shoes to
// head. Most of them pace a few steps up and down their own bit of floor; the rest stand, shift
// their weight and look around. They do not react to anything. Decoration only: no names, no
// numbers, no clicks.
import { useFrame } from '@react-three/fiber'
import { useLayoutEffect, useMemo, useRef } from 'react'
import { Color, type InstancedMesh, Object3D } from 'three'
import { POSES, type CrowdSpot } from '@/lib/floor'
import { PARTS, useFigures, type Figure } from './People'

const dummy = new Object3D()
const tint = new Color()

const SUITS = ['#27324a', '#3b4250', '#59606c', '#1f2937', '#4a5568']
const SKINS = ['#e3c0a0', '#c58c62', '#f0cfb4', '#8a5a3c', '#d7a077']
const HAIRS = ['#2a1d14', '#4a3222', '#151515', '#8a8a8a', '#7a5a3a']
const TIES = ['#7d2b33', '#2b4a6e', '#6b5a2e', '#2a5a58', '#565b66']

export function Crowd({ spots, still }: { spots: CrowdSpot[]; still: boolean }) {
  const figures = useFigures('far')
  const groups = useMemo(() => POSES.map((_, p) => spots.filter((s) => s.pose % POSES.length === p)), [spots])
  return (
    <group>
      {POSES.map((pose, p) => groups[p]!.length > 0 && <Standing key={`${pose}-${groups[p]!.length}`} figure={figures[pose]} spots={groups[p]!} still={still} />)}
    </group>
  )
}

/** Everybody of the crowd in one pose: one instanced mesh per part. Keyed by count: an instanced mesh cannot grow. */
function Standing({ figure, spots, still }: { figure: Figure; spots: CrowdSpot[]; still: boolean }) {
  const meshes = useRef<(InstancedMesh | null)[]>([])
  // each person moves in their own time; two in three walk, the others stand
  const habits = useMemo(
    () =>
      spots.map((s, i) => {
        const walks = (s.tone + i) % 3 !== 0
        const pace = 0.45 + (s.scale - 0.95) * 4.5
        return {
          phase: s.turn * 7,
          pace: walks ? 0.55 + (pace % 0.35) : pace,
          look: 0.1 + (s.tone % 3) * 0.05,
          walks,
          // a short beat, kept under the 1.6 clear of a bot that every spot has
          reach: 0.45 + ((s.tone * 7 + i * 3) % 5) * 0.06,
          way: s.turn + ((s.tone + i) % 2 ? 0.9 : -0.9),
        }
      }),
    [spots],
  )

  const place = (t: number) => {
    spots.forEach((s, i) => {
      const h = habits[i]!
      const a = t * h.pace + h.phase
      if (h.walks) {
        // up and down the beat: slow at the ends, turning round there, a step's bob in between
        const along = Math.sin(a) * h.reach
        const speed = Math.cos(a)
        const facing = h.way + (Math.PI / 2) * (1 - Math.tanh(speed * 5))
        const step = Math.sin(a * 9) * Math.abs(speed)
        dummy.position.set(s.x + Math.sin(h.way) * along, Math.abs(step) * 0.03, s.z + Math.cos(h.way) * along)
        dummy.rotation.set(Math.abs(speed) * 0.03, facing, step * 0.03)
        dummy.scale.setScalar(s.scale)
        dummy.updateMatrix()
        for (const m of meshes.current) m?.setMatrixAt(i, dummy.matrix)
        return
      }
      // look around slowly, lean from one foot to the other
      const shift = Math.sin(a * 0.6) * 0.045
      dummy.position.set(s.x + Math.cos(s.turn) * shift, 0, s.z - Math.sin(s.turn) * shift)
      dummy.rotation.set(Math.sin(a * 0.83) * 0.012, s.turn + Math.sin(a) * h.look, Math.sin(a * 0.6) * 0.022)
      dummy.scale.setScalar(s.scale)
      dummy.updateMatrix()
      for (const m of meshes.current) m?.setMatrixAt(i, dummy.matrix)
    })
    for (const m of meshes.current) if (m) m.instanceMatrix.needsUpdate = true
  }

  useLayoutEffect(() => {
    place(0)
    PARTS.forEach((part, k) => {
      const m = meshes.current[k]
      if (!m) return
      spots.forEach((s, i) => {
        const n = s.tone + i
        if (part === 'cloth') tint.set(SUITS[s.tone % SUITS.length]!)
        else if (part === 'skin') tint.set(SKINS[n % SKINS.length]!)
        else if (part === 'hair') tint.set(HAIRS[(n * 3) % HAIRS.length]!)
        else if (part === 'tie') tint.set(TIES[(n * 2) % TIES.length]!)
        else tint.set('#ffffff')
        m.setColorAt(i, tint)
      })
      if (m.instanceColor) m.instanceColor.needsUpdate = true
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [spots])

  useFrame(({ clock }) => {
    if (!still) place(clock.elapsedTime)
  })

  return (
    <>
      {PARTS.map((part, k) => (
        <instancedMesh
          key={part}
          ref={(m) => {
            meshes.current[k] = m
          }}
          args={[figure.parts[part], undefined, spots.length]}
          castShadow={part === 'cloth' || part === 'skin'}
          receiveShadow
          frustumCulled={false}
        >
          <meshStandardMaterial vertexColors roughness={part === 'fixed' ? 0.6 : 0.85} />
        </instancedMesh>
      ))}
    </>
  )
}
