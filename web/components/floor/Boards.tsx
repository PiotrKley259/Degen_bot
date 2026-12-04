'use client'

// The ticker ribbon that runs along the balcony fronts of the model, where the stock prices
// would run. The stretch facing the gallery spells out what DegenBot is; the two side stretches
// run the live market (the bots as tickers and the assets they are calling, from the backend).
import { useFrame } from '@react-three/fiber'
import { useMemo } from 'react'
import { RepeatWrapping } from 'three'
import { BOARD, EXPLANATION, type TickerItem } from '@/lib/floor'
import { GAIN, led, LOSS, useCanvasTexture, useLedFont } from './textures'

// The model's ticker panels: a band on the balcony fronts, 5.1 to 5.64 m up, on three sides.
const Y = 5.37
const H = 0.84
const SIDE_X = 14.5
const REAR_Z = -10.5
const SOUTH_Z = 13.8
const REAR_W = SIDE_X * 2
const SIDE_W = SOUTH_Z - REAR_Z
const SCREEN = '#05070b'
const WHITE = '#f4f7fb'
const BLUE = '#6fb6ff'

/** `run`: the stretch facing the gallery scrolls (screens too narrow to show the whole line at once). */
export function Ribbon({ items, still, run }: { items: TickerItem[]; still: boolean; run: boolean }) {
  return (
    <group>
      <Explanation run={run && !still} />
      <Tape items={items} still={still} />
      <HangingBoard />
    </group>
  )
}

// The screen of the model's central hanging array that faces the gallery.
const BOARD_W = 4.52
const BOARD_H = 2.38

/** The big hanging board: what DegenBot is, as a title and three steps. */
function HangingBoard() {
  const font = useLedFont()
  const texture = useCanvasTexture(
    1024,
    540,
    (ctx, w, h) => {
      ctx.fillStyle = SCREEN
      ctx.fillRect(0, 0, w, h)
      ctx.textBaseline = 'middle'
      ctx.fillStyle = '#0b4ea2'
      ctx.fillRect(0, 0, w, 84)
      ctx.font = led(60)
      ctx.fillStyle = WHITE
      ctx.fillText('DEGENBOT EXCHANGE', 36, 46)
      ctx.textAlign = 'right'
      ctx.fillStyle = '#b9f5cb'
      ctx.fillText('TESTNET', w - 36, 46)
      ctx.textAlign = 'left'
      const fit = (text: string, px: number) => {
        do ctx.font = led(px)
        while (ctx.measureText(text).width > w - 72 && (px -= 2) > 30)
      }
      const title = BOARD.title.toUpperCase()
      fit(title, 86)
      ctx.fillStyle = BLUE
      ctx.fillText(title, 36, 150)
      BOARD.steps.forEach((step, i) => {
        const y = 256 + i * 92
        ctx.fillStyle = GAIN
        ctx.font = led(70)
        ctx.fillText(String(i + 1), 36, y)
        const text = step.toUpperCase()
        fit(`00${text}`, 70)
        ctx.fillStyle = WHITE
        ctx.fillText(text, 96, y)
      })
    },
    [font],
  )
  return (
    <mesh position={[0, 8.1, 2.475]}>
      <planeGeometry args={[BOARD_W, BOARD_H]} />
      <meshBasicMaterial map={texture} toneMapped={false} />
    </mesh>
  )
}

function Explanation({ run }: { run: boolean }) {
  const font = useLedFont()
  const height = 128
  const width = Math.round((REAR_W / H) * height)
  const texture = useCanvasTexture(
    width,
    height,
    (ctx, w, h) => {
      ctx.fillStyle = SCREEN
      ctx.fillRect(0, 0, w, h)
      ctx.textBaseline = 'middle'
      const gap = 150
      let px = 112
      const total = () => {
        ctx.font = led(px)
        return EXPLANATION.reduce((sum, t) => sum + ctx.measureText(t.toUpperCase()).width, 0) + gap * (EXPLANATION.length - 1)
      }
      while (total() > w - 160 && px > 40) px -= 4
      let x = (w - total()) / 2
      EXPLANATION.forEach((t, i) => {
        const text = t.toUpperCase()
        ctx.fillStyle = i === 0 ? BLUE : WHITE
        ctx.fillText(text, x, h / 2 + 4)
        x += ctx.measureText(text).width
        if (i < EXPLANATION.length - 1) {
          ctx.fillStyle = GAIN
          ctx.fillRect(x + gap / 2 - 14, h / 2 - 14, 28, 28)
          x += gap
        }
      })
    },
    [font],
  )
  texture.wrapS = RepeatWrapping
  useFrame((_, delta) => {
    if (run) texture.offset.x = (texture.offset.x + (delta * 0.9) / REAR_W) % 1
    else if (texture.offset.x !== 0) texture.offset.x = 0
  })
  return (
    <group position={[0, Y, REAR_Z + 0.06]}>
      <mesh position={[0, 0, -0.03]}>
        <boxGeometry args={[REAR_W, H + 0.16, 0.05]} />
        <meshStandardMaterial color="#12161d" roughness={0.6} />
      </mesh>
      <mesh>
        <planeGeometry args={[REAR_W - 0.12, H]} />
        <meshBasicMaterial map={texture} toneMapped={false} />
      </mesh>
    </group>
  )
}

function Tape({ items, still }: { items: TickerItem[]; still: boolean }) {
  const font = useLedFont()
  const height = 96
  // Measure every item in the LED font, then draw them one after another on a strip that repeats seamlessly.
  const layout = useMemo(() => {
    const ctx = document.createElement('canvas').getContext('2d')!
    ctx.font = led(78)
    let x = 40
    const parts = items.map((it) => {
      const up = (it.change ?? 0) >= 0
      const value = `${it.change === null ? '' : up ? '▲ ' : '▼ '}${it.value}`
      const part = { it, value, x, vx: x + ctx.measureText(it.symbol).width + 18, up }
      x = part.vx + ctx.measureText(value).width + 90
      return part
    })
    return { parts, width: Math.min(8192, Math.max(1024, Math.ceil(x))) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items, font])
  const texture = useCanvasTexture(
    layout.width,
    height,
    (ctx, w, h) => {
      ctx.fillStyle = SCREEN
      ctx.fillRect(0, 0, w, h)
      ctx.textBaseline = 'middle'
      ctx.font = led(78)
      if (layout.parts.length === 0) {
        ctx.fillStyle = '#64748b'
        ctx.fillText('WAITING FOR THE MARKET', 40, h / 2 + 3)
        return
      }
      for (const p of layout.parts) {
        ctx.fillStyle = WHITE
        ctx.fillText(p.it.symbol, p.x, h / 2 + 3)
        ctx.fillStyle = p.it.change === null ? '#94a3b8' : p.up ? GAIN : LOSS
        ctx.fillText(p.value, p.vx, h / 2 + 3)
      }
    },
    [layout, font],
  )
  texture.wrapS = RepeatWrapping
  texture.repeat.x = SIDE_W / ((layout.width / height) * H)
  useFrame((_, delta) => {
    if (!still) texture.offset.x = (texture.offset.x + delta * (0.7 / ((layout.width / height) * H))) % 1
  })
  return (
    <>
      {[-1, 1].map((side) => (
        <group key={side} position={[side * (SIDE_X - 0.06), Y, (SOUTH_Z + REAR_Z) / 2]} rotation-y={-side * (Math.PI / 2)}>
          <mesh position={[0, 0, -0.03]}>
            <boxGeometry args={[SIDE_W, H + 0.16, 0.05]} />
            <meshStandardMaterial color="#12161d" roughness={0.6} />
          </mesh>
          <mesh>
            <planeGeometry args={[SIDE_W, H]} />
            <meshBasicMaterial map={texture} toneMapped={false} />
          </mesh>
        </group>
      ))}
    </>
  )
}
