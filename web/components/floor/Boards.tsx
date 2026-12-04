'use client'

// The back wall: a curved stock panel with the market as arrows, and a scrolling ticker tape.
import { useFrame } from '@react-three/fiber'
import { useMemo } from 'react'
import { DoubleSide, RepeatWrapping } from 'three'
import type { TickerItem } from '@/lib/floor'
import { GAIN, GOLD, led, LOSS, useCanvasTexture, useLedFont } from './textures'

const BOARD_W = 8.6
const BOARD_H = 3.95
const BOARD_R = 9
const BOARD_ARC = BOARD_W / BOARD_R

/**
 * The stock panel on the back wall: a curved LED screen in a brass frame showing
 * the market as green and red arrows (the same items as the ticker).
 */
export function BigBoard({ items }: { items: TickerItem[] }) {
  const font = useLedFont()
  const texture = useCanvasTexture(
    1024,
    470,
    (ctx, w, h) => {
      ctx.fillStyle = '#060606'
      ctx.fillRect(0, 0, w, h)
      ctx.textBaseline = 'middle'
      ctx.fillStyle = GOLD
      ctx.font = led(42)
      ctx.fillText('DEGENBOT EXCHANGE', 40, 46)
      ctx.textAlign = 'right'
      ctx.fillStyle = GAIN
      ctx.fillText('TESTNET', w - 40, 46)
      ctx.textAlign = 'left'
      const shown = items.slice(0, 6)
      if (shown.length === 0) {
        ctx.fillStyle = '#64748b'
        ctx.font = led(56)
        ctx.fillText('WAITING FOR THE MARKET', 40, h / 2 + 20)
        return
      }
      shown.forEach((it, i) => {
        const col = i % 2
        const row = Math.floor(i / 2)
        const x = 40 + col * (w / 2)
        const y = 140 + row * 112
        const up = (it.change ?? 0) >= 0
        ctx.strokeStyle = up ? GAIN : LOSS
        ctx.lineWidth = 9
        ctx.lineCap = 'round'
        ctx.lineJoin = 'round'
        ctx.beginPath()
        if (up) {
          ctx.moveTo(x, y + 30)
          ctx.lineTo(x + 26, y)
          ctx.lineTo(x + 44, y + 14)
          ctx.lineTo(x + 78, y - 26)
          ctx.moveTo(x + 52, y - 26)
          ctx.lineTo(x + 78, y - 26)
          ctx.lineTo(x + 78, y)
        } else {
          ctx.moveTo(x + 40, y - 30)
          ctx.lineTo(x + 40, y + 30)
          ctx.moveTo(x + 16, y + 8)
          ctx.lineTo(x + 40, y + 32)
          ctx.lineTo(x + 64, y + 8)
        }
        ctx.stroke()
        ctx.font = led(54)
        ctx.fillStyle = '#f3ead8'
        ctx.fillText(it.symbol, x + 104, y)
        ctx.fillStyle = it.change === null ? '#94a3b8' : up ? GAIN : LOSS
        ctx.fillText(it.value, x + 104 + ctx.measureText(it.symbol).width + 22, y)
      })
    },
    [items, font],
  )
  // A slice of a cylinder bulging toward the floor; the frame is a slightly bigger slice behind it.
  return (
    <group position={[0, 5.05, -9.1 - BOARD_R]}>
      <mesh position={[0, 0, -0.08]}>
        <cylinderGeometry args={[BOARD_R, BOARD_R, BOARD_H + 0.36, 48, 1, true, -(BOARD_ARC + 0.05) / 2, BOARD_ARC + 0.05]} />
        <meshStandardMaterial color="#b08c48" metalness={0.75} roughness={0.35} side={DoubleSide} />
      </mesh>
      <mesh>
        <cylinderGeometry args={[BOARD_R + 0.02, BOARD_R + 0.02, BOARD_H, 48, 1, true, -BOARD_ARC / 2, BOARD_ARC]} />
        <meshBasicMaterial map={texture} toneMapped={false} />
      </mesh>
    </group>
  )
}

const TAPE_W = 26
const TAPE_H = 0.82

export function TickerTape({ items, still }: { items: TickerItem[]; still: boolean }) {
  const font = useLedFont()
  // Measure every item in the LED font, then draw them one after another on a strip that repeats seamlessly.
  const layout = useMemo(() => {
    const ctx = document.createElement('canvas').getContext('2d')!
    ctx.font = led(64)
    let x = 40
    const parts = items.map((it) => {
      const up = (it.change ?? 0) >= 0
      const value = `${it.change === null ? '' : up ? '▲ ' : '▼ '}${it.value}`
      const part = { it, value, x, vx: x + ctx.measureText(it.symbol).width + 16, up }
      x = part.vx + ctx.measureText(value).width + 80
      return part
    })
    return { parts, width: Math.min(8192, Math.max(1024, Math.ceil(x))) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items, font])
  const height = 96
  const texture = useCanvasTexture(
    layout.width,
    height,
    (ctx, w, h) => {
      ctx.fillStyle = '#020303'
      ctx.fillRect(0, 0, w, h)
      ctx.textBaseline = 'middle'
      ctx.font = led(64)
      if (layout.parts.length === 0) {
        ctx.fillStyle = '#475569'
        ctx.fillText('WAITING FOR THE MARKET', 40, h / 2)
        return
      }
      for (const p of layout.parts) {
        ctx.fillStyle = '#e2e8f0'
        ctx.fillText(p.it.symbol, p.x, h / 2)
        ctx.fillStyle = p.it.change === null ? '#94a3b8' : p.up ? GAIN : LOSS
        ctx.fillText(p.value, p.vx, h / 2)
      }
    },
    [layout, font],
  )
  texture.wrapS = RepeatWrapping
  texture.repeat.x = TAPE_W / ((layout.width / height) * TAPE_H)
  useFrame((_, delta) => {
    if (!still) texture.offset.x = (texture.offset.x + delta * (0.9 / (layout.width / height))) % 1
  })
  return (
    <group position={[0, 7.75, -9.05]}>
      <mesh>
        <boxGeometry args={[TAPE_W + 0.3, TAPE_H + 0.22, 0.1]} />
        <meshStandardMaterial color="#0b0d10" />
      </mesh>
      <mesh position={[0, 0, 0.06]}>
        <planeGeometry args={[TAPE_W, TAPE_H]} />
        <meshBasicMaterial map={texture} toneMapped={false} />
      </mesh>
    </group>
  )
}
