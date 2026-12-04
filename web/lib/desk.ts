// The desk computer is a 3D model seen through a fixed window: the plane of its screen fills a
// known rectangle of the picture whatever the eye does, so the live page content can lie flat
// on the screen while the case and the stand move in perspective around it.
// Lengths are in model units, measured on the plane of the screen (z = 0, desk top at y = 0).

/** The part of the screen plane that the picture shows. */
export const FRAME = { width: 11.4, bottom: -0.7, top: 10.2 }
/** The front of the case. */
export const BEZEL = { width: 10, height: 8.2, bottom: 1 }
/** The glass: where the page content lies. */
export const GLASS = { width: 8.6, height: 6.5, bottom: 2.2 }
/** The far end of the case: half its width, how far back it is, and how much lower its top is than the front's. */
export const REAR = { half: 3.1, z: -7.9, drop: 0.45 }
/** How far the eye is from the screen, and where it rests. */
export const EYE = { distance: 30, x: 0, y: 13.5, sway: 1.4, lift: 1.2 }

const frameHeight = FRAME.top - FRAME.bottom
const pct = (v: number) => `${(v * 100).toFixed(3)}%`

/** A rectangle of the screen plane as CSS left, top, width and height of the picture. */
export function placed(box: { width: number; height: number; bottom: number }) {
  return {
    left: pct((FRAME.width - box.width) / 2 / FRAME.width),
    top: pct((FRAME.top - (box.bottom + box.height)) / frameHeight),
    width: pct(box.width / FRAME.width),
    height: pct(box.height / frameHeight),
  }
}

export const FRAME_RATIO = `${FRAME.width} / ${frameHeight}`

/**
 * Where a point of the model lands on the screen plane for an eye at (ex, ey): the picture is
 * an off-axis projection, so points on the plane (z = 0) do not move when the eye does.
 */
export function onScreenPlane(point: { x: number; y: number; z: number }, eye: { x: number; y: number }) {
  const k = EYE.distance / (EYE.distance - point.z)
  return { x: eye.x + (point.x - eye.x) * k, y: eye.y + (point.y - eye.y) * k }
}

/** The eye for a pointer position (-1..1 across the window) and how far down the computer sits in the window (-1..1). */
export function eyeFor(pointer: number, drop: number) {
  const clamp = (v: number) => Math.max(-1, Math.min(1, v))
  return { x: EYE.x + clamp(pointer) * EYE.sway, y: EYE.y + clamp(drop) * EYE.lift }
}

/** The picture's height for a width of 1, for sizing it from the height of the window. */
export const FRAME_WIDE = FRAME.width / frameHeight
