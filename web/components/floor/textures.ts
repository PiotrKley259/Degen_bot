'use client'

// Text on the boards and screens is drawn on a 2D canvas in the VT323 LED font
// (public/fonts, SIL Open Font License) and used as a texture.
import { useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import { CanvasTexture, LinearFilter, SRGBColorSpace } from 'three'

export const LED_FONT = 'VT323'
let fontPromise: Promise<void> | null = null

/** True once the LED font is loaded (falls back to monospace if it fails). */
export function useLedFont(): boolean {
  const [ready, setReady] = useState(false)
  useEffect(() => {
    fontPromise ??= new FontFace(LED_FONT, 'url(/fonts/VT323-Regular.ttf)')
      .load()
      .then((f) => void document.fonts.add(f))
      .catch(() => undefined)
    let live = true
    void fontPromise.then(() => live && setReady(true))
    return () => {
      live = false
    }
  }, [])
  return ready
}

/** A canvas texture redrawn whenever `deps` change. */
export function useCanvasTexture(width: number, height: number, draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void, deps: unknown[]) {
  const texture = useMemo(() => {
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const t = new CanvasTexture(canvas)
    t.colorSpace = SRGBColorSpace
    t.minFilter = LinearFilter
    t.anisotropy = 4
    return t
  }, [width, height])
  useEffect(() => {
    const canvas = texture.image as HTMLCanvasElement
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    ctx.clearRect(0, 0, canvas.width, canvas.height)
    draw(ctx, canvas.width, canvas.height)
    texture.needsUpdate = true
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [texture, ...deps])
  useEffect(() => () => texture.dispose(), [texture])
  return texture
}

export const led = (px: number) => `${px}px ${LED_FONT}, ui-monospace, monospace`

/** prefers-reduced-motion, live. */
export function useReducedMotion(): boolean {
  return useSyncExternalStore(
    (cb) => {
      const m = window.matchMedia('(prefers-reduced-motion: reduce)')
      m.addEventListener('change', cb)
      return () => m.removeEventListener('change', cb)
    },
    () => window.matchMedia('(prefers-reduced-motion: reduce)').matches,
    () => false,
  )
}

export const GAIN = '#8fdc8a'
export const LOSS = '#ff6f5e'
export const GOLD = '#f4a150'
export const VENUE_COLOR: Record<string, string> = { derive: '#22d3ee', binance: '#f59e0b' }
