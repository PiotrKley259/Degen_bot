'use client'

// The back wall: a big board with the ranking and a scrolling ticker tape.
import { useFrame } from '@react-three/fiber'
import { useMemo } from 'react'
import { RepeatWrapping } from 'three'
import type { RankRow } from '@/lib/api-types'
import type { TickerItem } from '@/lib/floor'
import { pct, score } from '@/lib/format'
import { GAIN, GOLD, led, LOSS, useCanvasTexture, useLedFont } from './textures'

export type BoardData = { rows: RankRow[]; king: string | null; windowDays: number; names: Record<string, string> } | null

export function BigBoard({ board }: { board: BoardData }) {
  const font = useLedFont()
  const texture = useCanvasTexture(
    1024,
    440,
    (ctx, w, h) => {
      ctx.fillStyle = '#05070a'
      ctx.fillRect(0, 0, w, h)
      ctx.textBaseline = 'middle'
      ctx.fillStyle = '#7dd3fc'
      ctx.font = led(46)
      ctx.fillText(board ? `BIG BOARD  ${board.windowDays}-DAY SCORE` : 'BIG BOARD', 34, 40)
      ctx.fillStyle = '#1e293b'
      ctx.fillRect(34, 72, w - 68, 3)
      if (!board || board.rows.length === 0) {
        ctx.fillStyle = '#64748b'
        ctx.font = led(44)
        ctx.fillText(board ? 'NO RANKING YET' : 'WAITING FOR THE BACKEND', 34, 160)
        return
      }
      board.rows.slice(0, 5).forEach((r, i) => {
        const y = 112 + i * 62
        const king = r.label === board.king
        ctx.font = led(50)
        ctx.fillStyle = king ? GOLD : '#e2e8f0'
        ctx.fillText(`${r.rank}`, 34, y)
        const name = (board.names[r.label] ?? r.display_name).toUpperCase()
        // The name stops before the score column; an unranked bot shows a dash there.
        const label = king ? `${name} (KING)` : name
        let fit = label
        while (fit.length > 4 && ctx.measureText(fit).width > 560) fit = fit.slice(0, -1)
        ctx.fillText(fit === label ? label : `${fit.trimEnd()}…`, 90, y)
        ctx.textAlign = 'right'
        ctx.fillStyle = r.qualified ? '#e2e8f0' : '#64748b'
        ctx.fillText(r.qualified ? score(r.score).toUpperCase() : '--', 760, y)
        ctx.fillStyle = r.return_pct >= 0 ? GAIN : LOSS
        ctx.fillText(pct(r.return_pct), w - 34, y)
        ctx.textAlign = 'left'
      })
    },
    [board, font],
  )
  return (
    <group position={[0, 5.05, -9.1]}>
      <mesh>
        <boxGeometry args={[8.6, 3.95, 0.12]} />
        <meshStandardMaterial color="#0f172a" emissive="#0ea5e9" emissiveIntensity={0.12} />
      </mesh>
      <mesh position={[0, 0, 0.07]}>
        <planeGeometry args={[8.3, 3.57]} />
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
