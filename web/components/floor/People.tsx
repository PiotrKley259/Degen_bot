'use client'

// The people of the hall: one businessman in a suit, in five poses, from the team's models
// (built by scripts/people.mjs). Each pose is five meshes that are coloured apart: the suit,
// the skin, the hair, the tie, and the parts that keep their own colours (shirt, eyes, shoes,
// phone, briefcase). The bots use the detailed file, the crowd the light one.
import { useGLTF } from '@react-three/drei'
import { useMemo } from 'react'
import { Color, type BufferGeometry, type Mesh } from 'three'
import { POSES, type Pose } from '@/lib/floor'

export const PARTS = ['cloth', 'skin', 'hair', 'tie', 'fixed'] as const
export type Part = (typeof PARTS)[number]
/** One pose: a mesh per part, the colour the model gives each tinted part, and the top of the head. */
export type Figure = { parts: Record<Part, BufferGeometry>; base: Record<Part, Color>; crown: [number, number, number] }

const FILES = { near: '/models/people.glb', far: '/models/crowd.glb' }

export function useFigures(level: keyof typeof FILES): Record<Pose, Figure> {
  const { nodes } = useGLTF(FILES[level])
  return useMemo(() => {
    const out = {} as Record<Pose, Figure>
    for (const pose of POSES) {
      const parts = {} as Record<Part, BufferGeometry>
      const base = {} as Record<Part, Color>
      for (const part of PARTS) {
        const mesh = nodes[`${pose}_${part}`] as Mesh
        // the files carry no normals: smooth ones are worked out once here
        if (!mesh.geometry.attributes.normal) mesh.geometry.computeVertexNormals()
        parts[part] = mesh.geometry
        const c = (mesh.userData as { color?: [number, number, number] }).color
        base[part] = c ? new Color().setRGB(c[0], c[1], c[2]) : new Color('#ffffff')
      }
      parts.hair.computeBoundingBox()
      const box = parts.hair.boundingBox!
      out[pose] = { parts, base, crown: [(box.min.x + box.max.x) / 2, box.max.y, (box.min.z + box.max.z) / 2] }
    }
    return out
  }, [nodes])
}
useGLTF.preload(FILES.near)
useGLTF.preload(FILES.far)
