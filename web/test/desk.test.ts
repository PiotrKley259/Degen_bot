// The desk computer: the page content must lie on the model's glass whatever the eye does, and
// the picture must hold the whole model.
import { describe, expect, it } from 'vitest'
import { BEZEL, EYE, eyeFor, FRAME, GLASS, onScreenPlane, placed } from '../lib/desk'

const eyes = [-1, 0, 1].flatMap((p) => [-1, 0, 1].map((d) => eyeFor(p, d)))

describe('desk computer', () => {
  it('keeps the screen plane still while the eye moves', () => {
    for (const eye of eyes) {
      const corner = onScreenPlane({ x: GLASS.width / 2, y: GLASS.bottom, z: 0 }, eye)
      expect(corner.x).toBeCloseTo(GLASS.width / 2)
      expect(corner.y).toBeCloseTo(GLASS.bottom)
    }
  })

  it('places the glass inside the case and the case inside the picture', () => {
    const num = (v: string) => Number.parseFloat(v)
    const glass = placed(GLASS)
    const bezel = placed(BEZEL)
    for (const box of [glass, bezel]) {
      expect(num(box.left)).toBeGreaterThan(0)
      expect(num(box.top)).toBeGreaterThan(0)
      expect(num(box.left) + num(box.width)).toBeLessThan(100)
      expect(num(box.top) + num(box.height)).toBeLessThan(100)
    }
    expect(num(glass.left)).toBeGreaterThan(num(bezel.left))
    expect(num(glass.top)).toBeGreaterThan(num(bezel.top))
    expect(num(glass.top) + num(glass.height)).toBeLessThan(num(bezel.top) + num(bezel.height))
  })

  it('shows the top of the case, and holds the back of it and the keyboard for every eye', () => {
    const top = BEZEL.bottom + BEZEL.height
    for (const eye of eyes) {
      expect(eye.y).toBeGreaterThan(top + 2) // the eye is above the case: its top is in view
      const rear = onScreenPlane({ x: 3.1, y: top - 0.75, z: -7.9 }, eye)
      const keys = onScreenPlane({ x: 4.25, y: 0, z: 4.9 }, eye)
      expect(rear.y).toBeGreaterThan(top)
      expect(rear.y).toBeLessThan(FRAME.top)
      expect(keys.y).toBeGreaterThan(FRAME.bottom)
      expect(Math.abs(keys.x)).toBeLessThan(FRAME.width / 2)
    }
    expect(EYE.distance).toBeGreaterThan(10)
  })
})
