'use client'

// A trading post: a round counter with a ring of screens showing the venue and
// how many proposals are open there.
import type { Vec2 } from '@/lib/floor'
import { led, useCanvasTexture, useLedFont, VENUE_COLOR } from './textures'

export function TradingPost({ id, post, open }: { id: string; post: Vec2 & { title: string }; open: number | null }) {
  const font = useLedFont()
  const color = VENUE_COLOR[id] ?? '#94a3b8'
  const texture = useCanvasTexture(
    512,
    256,
    (ctx, w, h) => {
      ctx.fillStyle = '#04070b'
      ctx.fillRect(0, 0, w, h)
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.fillStyle = color
      ctx.font = led(66)
      ctx.fillText(post.title, w / 2, h * 0.32)
      ctx.fillStyle = '#e2e8f0'
      ctx.font = led(58)
      ctx.fillText(open === null ? '--' : `${open} OPEN`, w / 2, h * 0.72)
    },
    [open, font, color, post.title],
  )
  const screens = 6
  return (
    <group position={[post.x, 0, post.z]}>
      {/* counter */}
      <mesh position={[0, 0.55, 0]} castShadow receiveShadow>
        <cylinderGeometry args={[1.15, 1.25, 1.1, 40]} />
        <meshStandardMaterial color="#e9dcc2" roughness={1} />
      </mesh>
      <mesh position={[0, 1.12, 0]}>
        <cylinderGeometry args={[1.22, 1.22, 0.06, 40]} />
        <meshStandardMaterial color="#f3ead8" roughness={1} />
      </mesh>
      <mesh position={[0, 1.13, 0]} rotation-x={Math.PI / 2}>
        <torusGeometry args={[1.2, 0.05, 6, 48]} />
        <meshStandardMaterial color="#f4a150" roughness={0.6} />
      </mesh>
      {/* pole and ring of screens */}
      <mesh position={[0, 2.1, 0]}>
        <cylinderGeometry args={[0.09, 0.09, 2, 12]} />
        <meshStandardMaterial color="#1b1612" roughness={1} />
      </mesh>
      {Array.from({ length: screens }, (_, i) => {
        const a = (i / screens) * Math.PI * 2
        return (
          <group key={i} position={[Math.sin(a) * 1.02, 3.05, Math.cos(a) * 1.02]} rotation-y={a}>
            <mesh>
              <boxGeometry args={[1.12, 0.62, 0.06]} />
              <meshBasicMaterial color="#0d0d0d" />
            </mesh>
            <mesh position={[0, 0, 0.035]}>
              <planeGeometry args={[1.06, 0.56]} />
              <meshBasicMaterial map={texture} toneMapped={false} />
            </mesh>
          </group>
        )
      })}
      <mesh position={[0, 3.42, 0]} rotation-x={Math.PI / 2}>
        <torusGeometry args={[1.08, 0.035, 8, 48]} />
        <meshBasicMaterial color={color} toneMapped={false} />
      </mesh>
      <mesh position={[0, 2.68, 0]} rotation-x={Math.PI / 2}>
        <torusGeometry args={[1.08, 0.035, 8, 48]} />
        <meshBasicMaterial color={color} toneMapped={false} />
      </mesh>
    </group>
  )
}
