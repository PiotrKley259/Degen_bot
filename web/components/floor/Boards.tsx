'use client'

// The lit boards of the hall. The big screen hanging over the floor presents the project:
// what DegenBot is and how to play. The ticker ribbon along the balcony fronts, where the
// stock prices would run, runs real crypto prices on all three sides (app/api/market).
import { useFrame } from '@react-three/fiber'
import { useMemo } from 'react'
import { PlaneGeometry, RepeatWrapping } from 'three'
import { ARROW } from '@/components/Logo'
import { BOARD, changeText, type Board, type TickerItem } from '@/lib/floor'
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
const DIM = '#c3cedd'
// the big screen is an old tube monitor: green and amber phosphor on black glass, in a beige case
const PHOSPHOR = '#63ff93'
const AMBER = '#ffb83d'
const GLASS = '#020604'
const CASE = '#cdc4aa'

/** `note`: what the tape says while it has no prices. */
export function Ribbon({ items, note, still, board }: { items: TickerItem[]; note: string; still: boolean; board: Board }) {
  return (
    <group>
      <Tape items={items} note={note} still={still} />
      <MainBoard board={board} />
    </group>
  )
}

/** Lines of `text` no wider than `width`, in the current font. */
function wrap(ctx: CanvasRenderingContext2D, text: string, width: number): string[] {
  const lines: string[] = []
  let line = ''
  for (const word of text.split(' ')) {
    const next = line ? `${line} ${word}` : word
    if (line && ctx.measureText(next).width > width) {
      lines.push(line)
      line = word
    } else line = next
  }
  if (line) lines.push(line)
  return lines
}

/** The big screen over the floor: the project in two sentences and its numbered steps. */
function MainBoard({ board }: { board: Board }) {
  const font = useLedFont()
  const cw = board.tall ? 1024 : 2048
  const ch = Math.round((cw * board.height) / board.width)
  const texture = useCanvasTexture(
    cw,
    ch,
    (ctx, w, h) => {
      const pad = Math.round(w * 0.028)
      // the dark surround of the tube, and the glass with its rounded corners
      ctx.fillStyle = '#17181a'
      ctx.fillRect(0, 0, w, h)
      ctx.save()
      ctx.beginPath()
      ctx.roundRect(0, 0, w, h, w * 0.022)
      ctx.clip()
      const tube = ctx.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, Math.hypot(w, h) / 2)
      tube.addColorStop(0, '#06160d')
      tube.addColorStop(1, GLASS)
      ctx.fillStyle = tube
      ctx.fillRect(0, 0, w, h)
      ctx.textBaseline = 'middle'
      ctx.textAlign = 'left'
      /** Lettering in a phosphor colour, with its glow. */
      const ink = (color: string, glow = w * 0.006) => {
        ctx.fillStyle = ctx.shadowColor = color
        ctx.shadowBlur = glow
      }
      /** What the glass adds over the picture: scan lines, dark corners and a faint reflection. */
      const glass = () => {
        ctx.shadowBlur = 0
        const line = Math.max(3, Math.round(h / 170))
        ctx.fillStyle = 'rgb(0 0 0 / 0.2)'
        for (let y = line; y < h; y += line * 2) ctx.fillRect(0, y, w, line)
        const edge = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.55, w / 2, h / 2, Math.hypot(w, h) / 2)
        edge.addColorStop(0, 'rgb(0 0 0 / 0)')
        edge.addColorStop(1, 'rgb(0 0 0 / 0.4)')
        ctx.fillStyle = edge
        ctx.fillRect(0, 0, w, h)
        const glare = ctx.createLinearGradient(0, 0, w * 0.5, h * 0.9)
        glare.addColorStop(0, 'rgb(255 255 255 / 0.07)')
        glare.addColorStop(0.45, 'rgb(255 255 255 / 0)')
        ctx.fillStyle = glare
        ctx.fillRect(0, 0, w, h)
        ctx.restore()
      }
      // the name line, ruled off like the top line of a terminal
      const bar = Math.round(Math.min(h * 0.15, w * 0.045))
      ink(PHOSPHOR, w * 0.003)
      ctx.fillRect(pad, bar - 3, w - pad * 2, 3)
      ctx.font = led(Math.round(bar * 0.8))
      // the mark: the stock arrow of the logo, in the bar's height
      const mark = bar * 0.78
      const at = (p: readonly [number, number]) => [pad + (p[0] / 40) * mark, (bar - mark) / 2 + (p[1] / 40) * mark] as const
      ink('#ff8a1f', w * 0.003)
      ctx.strokeStyle = ctx.fillStyle
      ctx.lineWidth = (5.4 / 40) * mark
      ctx.lineJoin = 'miter'
      ctx.beginPath()
      ARROW.line.forEach((p, i) => (i ? ctx.lineTo(...at(p)) : ctx.moveTo(...at(p))))
      ctx.stroke()
      ctx.beginPath()
      ARROW.head.forEach((p, i) => (i ? ctx.lineTo(...at(p)) : ctx.moveTo(...at(p))))
      ctx.fill()
      ink(PHOSPHOR)
      ctx.fillText(BOARD.name.toUpperCase(), pad + mark * 1.15, bar / 2 - 2)
      ctx.textAlign = 'left'

      const top = bar + pad * 0.7
      const room = h - top - pad * 0.7
      const headline = [...BOARD.headline, ...BOARD.reply].map((l) => l.toUpperCase())
      const steps = BOARD.steps.map((s) => s.toUpperCase())
      // the biggest lettering whose lines fit a box
      const fit = (lines: string[], width: number, height: number, leading: number) => {
        let px = Math.floor(height / (lines.length * leading))
        for (; px > 20; px -= 2) {
          ctx.font = led(px)
          if (lines.every((l) => ctx.measureText(l).width <= width)) break
        }
        return px
      }
      const drawHeadline = (x: number, y: number, width: number, height: number) => {
        const px = fit(headline, width, height, 0.92)
        const step = px * 0.92
        const start = y + (height - step * headline.length) / 2
        ctx.font = led(px)
        headline.forEach((line, i) => {
          ink(i >= BOARD.headline.length ? AMBER : PHOSPHOR, px * 0.16)
          ctx.fillText(line, x, start + step * (i + 0.5))
        })
      }
      if (board.tall) {
        // narrow screens: the headline, and the one thing to do
        const foot = Math.round(room * 0.2)
        drawHeadline(pad, top, w - pad * 2, room - foot)
        const step = steps[BOARD.phoneStep]!
        const px = fit([step], w - pad * 2, foot, 1)
        ctx.font = led(px)
        ink(PHOSPHOR, px * 0.16)
        ctx.fillText(step, pad, h - pad * 0.7 - foot / 2)
        glass()
        return
      }
      // the headline takes the narrower part: the steps are sentences and need the width
      const split = Math.round(w * 0.4)
      drawHeadline(pad, top, split - pad * 1.6, room)
      // the steps, numbered, each on one or two lines
      const x = split + pad * 0.4
      const width = w - x - pad
      let px = 72
      let blocks: string[][] = []
      const gap = () => px * 0.55
      const height = () => blocks.reduce((sum, b) => sum + b.length * px * 0.92, 0) + gap() * (blocks.length - 1)
      for (; px > 26; px -= 2) {
        ctx.font = led(px)
        blocks = steps.map((s) => wrap(ctx, s, width - px * 1.5))
        if (blocks.every((b) => b.length <= 2) && height() <= room) break
      }
      let y = top + (room - height()) / 2
      blocks.forEach((lines, i) => {
        ink(PHOSPHOR, px * 0.16)
        ctx.fillRect(x, y + px * 0.1, px * 0.95, px * 0.78)
        ctx.shadowBlur = 0
        ctx.fillStyle = GLASS
        ctx.textAlign = 'center'
        ctx.fillText(String(i + 1), x + px * 0.475, y + px * 0.5)
        ctx.textAlign = 'left'
        ink(i === BOARD.phoneStep ? AMBER : PHOSPHOR, px * 0.16)
        lines.forEach((line, k) => ctx.fillText(line, x + px * 1.5, y + px * 0.92 * (k + 0.5)))
        y += lines.length * px * 0.92 + gap()
      })
      glass()
    },
    [font, board.tall],
  )
  const mid = (board.top + board.bottom) / 2
  const rods = [-0.36, 0.36].map((k) => k * board.width)
  return (
    <group position={[0, mid, board.z]}>
      {/* the beige case of the tube and the rods it hangs from */}
      <mesh position={[0, 0, -0.09]}>
        <boxGeometry args={[board.width + 0.3, board.height + 0.3, 0.16]} />
        <meshStandardMaterial color={CASE} roughness={0.75} />
      </mesh>
      {rods.map((x) => (
        <mesh key={x} position={[x, board.height / 2 + (14.6 - board.top) / 2, -0.09]}>
          <boxGeometry args={[0.08, 14.6 - board.top, 0.08]} />
          <meshStandardMaterial color="#12161d" roughness={0.6} />
        </mesh>
      ))}
      <mesh>
        <planeGeometry args={[board.width, board.height]} />
        <meshBasicMaterial map={texture} toneMapped={false} />
      </mesh>
    </group>
  )
}

/** A strip of the ribbon: the tape's texture repeated along its length. */
function Strip({ width, repeat, children }: { width: number; repeat: number; children: React.ReactNode }) {
  const geometry = useMemo(() => {
    const g = new PlaneGeometry(width, H)
    const uv = g.attributes.uv!
    for (let i = 0; i < uv.count; i++) uv.setX(i, uv.getX(i) * repeat)
    return g
  }, [width, repeat])
  return (
    <>
      <mesh position={[0, 0, -0.03]}>
        <boxGeometry args={[width + 0.12, H + 0.16, 0.05]} />
        <meshStandardMaterial color="#12161d" roughness={0.6} />
      </mesh>
      <mesh geometry={geometry}>{children}</mesh>
    </>
  )
}

function Tape({ items, note, still }: { items: TickerItem[]; note: string; still: boolean }) {
  const font = useLedFont()
  const height = 96
  // Measure every item in the LED font, then draw them one after another on a strip that repeats seamlessly.
  const layout = useMemo(() => {
    const ctx = document.createElement('canvas').getContext('2d')!
    ctx.font = led(78)
    let x = 40
    const parts = items.map((it) => {
      const change = it.change === null ? '' : changeText(it.change)
      const vx = x + ctx.measureText(it.symbol).width + 20
      const cx = vx + ctx.measureText(it.value).width + 20
      const part = { it, change, x, vx, cx }
      x = cx + ctx.measureText(change).width + 96
      return part
    })
    if (parts.length === 0) x += ctx.measureText(note).width + 200
    return { parts, width: Math.min(8192, Math.max(1024, Math.ceil(x))) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items, note, font])
  const texture = useCanvasTexture(
    layout.width,
    height,
    (ctx, w, h) => {
      ctx.fillStyle = SCREEN
      ctx.fillRect(0, 0, w, h)
      ctx.textBaseline = 'middle'
      ctx.font = led(78)
      if (layout.parts.length === 0) {
        ctx.fillStyle = '#8fa0b5'
        ctx.fillText(note, 40, h / 2 + 3)
        return
      }
      for (const p of layout.parts) {
        ctx.fillStyle = WHITE
        ctx.fillText(p.it.symbol, p.x, h / 2 + 3)
        ctx.fillStyle = DIM
        ctx.fillText(p.it.value, p.vx, h / 2 + 3)
        ctx.fillStyle = (p.it.change ?? 0) >= 0 ? GAIN : LOSS
        ctx.fillText(p.change, p.cx, h / 2 + 3)
      }
    },
    [layout, font],
  )
  texture.wrapS = RepeatWrapping
  // metres of ribbon that one copy of the tape covers
  const metres = (layout.width / height) * H
  useFrame((_, delta) => {
    if (!still) texture.offset.x = (texture.offset.x + (delta * 0.7) / metres) % 1
  })
  const material = <meshBasicMaterial map={texture} toneMapped={false} />
  return (
    <>
      <group position={[0, Y, REAR_Z + 0.06]}>
        <Strip width={REAR_W - 0.12} repeat={REAR_W / metres}>
          {material}
        </Strip>
      </group>
      {[-1, 1].map((side) => (
        <group key={side} position={[side * (SIDE_X - 0.06), Y, (SOUTH_Z + REAR_Z) / 2]} rotation-y={-side * (Math.PI / 2)}>
          <Strip width={SIDE_W} repeat={SIDE_W / metres}>
            {material}
          </Strip>
        </group>
      ))}
    </>
  )
}
