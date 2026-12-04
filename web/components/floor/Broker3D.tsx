'use client'

// One real bot on the floor: a bobblehead broker with googly eyes, in a jacket of
// its persona colour, with its badge number, a running gag per persona, its mood
// in how it moves, and a speech bubble when it has a proposal. Funny on purpose.
import { Html } from '@react-three/drei'
import { useFrame } from '@react-three/fiber'
import Link from 'next/link'
import { useMemo, useRef, useState } from 'react'
import { Color, Group, Mesh, Object3D, Shape, ShapeGeometry } from 'three'
import type { Bot, Call } from '@/lib/api-types'
import type { BrokerSlot } from '@/lib/floor'
import { personaLook, skinTone, shortName } from '@/lib/floor'
import { Gag } from './Gags'
import { GOLD } from './textures'

export const CAMERA_HOME = { x: 0, y: 5.4, z: 13.2 }
/** Brokers are drawn bigger than life so their faces and gags read from the gallery. */
export const FIGURE = 1.3
const HEAD_Y = 1.74
const HEAD_R = 0.27
/** Height of one bubble level, in the broker's own units (about one compact bubble on screen). */
const LEVEL_STEP = 1.05

export type Chatter = { label: string; text: string; stance: string | null; key: string }

type Props = {
  slot: BrokerSlot
  call: Call | undefined
  chatter: Chatter | null
  level: number
  fresh: boolean
  order: number
  mine: boolean
  king: boolean
  still: boolean
  overlays: boolean
  onOpen: (call: Call) => void
  onVisit: (label: string) => void
}

export function Broker3D({ slot, call, chatter, level, fresh, order, mine, king, still, overlays, onOpen, onVisit }: Props) {
  const d = slot.degen
  const persona = String(d.persona.key)
  const look = personaLook(persona)
  const index = Number(d.ens.records['degen-index'] ?? 0)
  const mood: Bot['mood'] | undefined = d.live?.mood
  const skin = useMemo(() => (mood === 'tilted' ? new Color(skinTone(index)).lerp(new Color('#ef4444'), 0.45).getStyle() : skinTone(index)), [index, mood])
  const facing = useMemo(() => Math.atan2(CAMERA_HOME.x - slot.x, CAMERA_HOME.z - slot.z), [slot.x, slot.z])
  const phase = useMemo(() => (index * 1.7) % (Math.PI * 2), [index])

  const body = useRef<Group>(null)
  const head = useRef<Group>(null)
  const armR = useRef<Group>(null)
  const armL = useRef<Group>(null)
  const pupils = useRef<(Mesh | null)[]>([])
  const jumpFrom = useRef<number | null>(null)
  const [hover, setHover] = useState(false)
  const pitching = !!call
  // the left arm holds the persona prop in front (teacup, soup, dice); Chad and Kevin keep it free
  const holds = persona === 'ath' || persona === 'moon' || persona === 'martingale'

  useFrame(({ clock }) => {
    const now = clock.elapsedTime
    const t = now + phase
    const b = body.current!
    const h = head.current!
    const L = armL.current!
    const R = armR.current!
    if (fresh && jumpFrom.current === null) jumpFrom.current = now
    if (!fresh) jumpFrom.current = null
    if (still) {
      b.position.set(0, hover ? 0.06 : 0, 0)
      b.rotation.set(mood === 'rekt' ? 0.22 : 0, 0, 0)
      R.rotation.set(0, 0, pitching ? 2.6 : 0.12)
      L.rotation.set(holds ? -1 : 0, 0, holds ? 0.25 : -0.12)
      return
    }
    let y = Math.sin(t * 1.6) * 0.012
    let rx = 0
    let rz = Math.sin(t * 0.8) * 0.03
    let hx = 0
    let hz = 0
    if (mood === 'hyped') y = Math.abs(Math.sin(t * 5)) * 0.14
    else if (mood === 'happy') y = Math.abs(Math.sin(t * 3)) * 0.05
    else if (mood === 'nervous') rz = Math.sin(t * 23) * 0.025
    else if (mood === 'tilted') rz = 0.14 + Math.sin(t * 0.7) * 0.04
    else if (mood === 'rekt') {
      rx = 0.26
      hx = 0.4
    }
    if (persona === 'moon') rz += Math.sin(t * 1.1) * 0.07 // rocks, never worried
    if (jumpFrom.current !== null) {
      const s = now - jumpFrom.current
      if (s < 3) y += Math.abs(Math.sin(s * 7)) * 0.45 * (1 - s / 3)
    }
    b.position.set(0, y + (hover ? 0.06 : 0), 0)
    b.rotation.set(rx, 0, rz)
    // bobblehead: the head wobbles on a spring, more when the body moves
    const wobble = mood === 'hyped' ? 0.16 : mood === 'nervous' ? 0.12 : 0.06
    h.rotation.set(hx + Math.sin(t * 4.3) * wobble * 0.5, Math.sin(t * 0.5) * 0.18, hz + Math.sin(t * 3.7) * wobble)
    // googly pupils roll around
    const jig = mood === 'nervous' ? 0.03 : 0.016
    pupils.current.forEach((p, i) => {
      if (!p) return
      p.position.x = (i ? 0.1 : -0.1) + Math.sin(t * (mood === 'nervous' ? 13 : 3.1) + i * 2) * jig
      p.position.y = 0.06 + Math.cos(t * (mood === 'nervous' ? 11 : 2.3) + i) * jig - (mood === 'rekt' ? 0.03 : 0)
    })

    // arms: the pitching arm waves its ticket over the crowd; the rest is the persona gag
    let rArm = pitching ? 2.55 + Math.sin(t * 6) * 0.22 : 0.12 + Math.sin(t * 1.6) * 0.03
    let lz = -0.12
    let lx = 0
    const cycle = (now + phase) % 8
    if (persona === 'train' && cycle > 6.2) {
      // double arm pump: CHOO CHOO
      const k = Math.abs(Math.sin((cycle - 6.2) * 7))
      lz = -2.3 - k * 0.3
      if (!pitching) rArm = 2.3 + k * 0.3
    } else if (persona === 'knife') {
      const k = (now + phase) % 7
      if (k > 0.15 && k < 1.1) {
        lz = -1.2 + Math.sin(k * 30) * 0.8 // grabs at the falling knife, misses
        if (!pitching) rArm = 1.2 + Math.sin(k * 30 + 1) * 0.8
      }
    } else if (persona === 'ath') {
      const sip = cycle > 5.5 && cycle < 7
      lx = sip ? -2.35 : -1.0
      lz = sip ? 0.55 : 0.25
    } else if (holds) {
      lx = -1.0
      lz = 0.25
    }
    if (mood === 'hyped' && persona !== 'ath' && !holds) lz = -0.6 - Math.abs(Math.sin(t * 5)) * 0.5
    R.rotation.set(0, 0, rArm)
    L.rotation.set(lx, 0, lz)
  })

  const open = pitching || mood === 'hyped'
  const smile = mood === 'happy' || mood === 'calm'
  const frown = mood === 'rekt' || mood === 'tilted' || mood === 'nervous'

  return (
    <group position={[slot.x, 0, slot.z]} scale={FIGURE}>
      {/* neon ring: a real bot, not scenery */}
      <mesh rotation-x={-Math.PI / 2} position={[0, 0.012, 0]}>
        <ringGeometry args={[0.46, 0.56, 40]} />
        <meshBasicMaterial color={king ? GOLD : look.jacket} toneMapped={false} transparent opacity={hover ? 1 : 0.75} />
      </mesh>
      {king && <KingLight />}

      <group
        rotation-y={facing}
        onClick={(e) => {
          e.stopPropagation()
          if (call) onOpen(call)
          else onVisit(d.label)
        }}
        onPointerOver={(e) => {
          e.stopPropagation()
          setHover(true)
          document.body.style.cursor = 'pointer'
        }}
        onPointerOut={() => {
          setHover(false)
          document.body.style.cursor = ''
        }}
      >
        <Gag persona={persona} still={still} phase={phase} feet />
        <group ref={body}>
          {[-0.12, 0.12].map((x) => (
            <group key={x}>
              <mesh position={[x, 0.42, 0]} castShadow>
                <capsuleGeometry args={[0.1, 0.5, 4, 10]} />
                <meshStandardMaterial color="#1b1612" roughness={1} />
              </mesh>
              <mesh position={[x, 0.06, 0.06]} castShadow>
                <boxGeometry args={[0.17, 0.1, 0.32]} />
                <meshStandardMaterial color="#0d0d0d" roughness={0.4} />
              </mesh>
            </group>
          ))}
          {/* trading jacket */}
          <mesh position={[0, 1.07, 0]} scale={[1.1, 1, 0.8]} castShadow>
            <capsuleGeometry args={[0.3, 0.42, 6, 16]} />
            <meshStandardMaterial color={look.jacket} roughness={1} emissive={look.jacket} emissiveIntensity={hover ? 0.25 : 0} />
          </mesh>
          <mesh position={[0, 1.25, 0.23]} rotation-x={-0.12}>
            <planeGeometry args={[0.16, 0.26]} />
            <meshBasicMaterial color="#fffdf6" />
          </mesh>
          <mesh position={[0, 1.2, 0.24]} rotation-x={-0.12}>
            <boxGeometry args={[0.05, 0.22, 0.01]} />
            <meshStandardMaterial color="#1b1612" />
          </mesh>
          <Badge index={index} />
          <Gag persona={persona} still={still} phase={phase} body />
          {/* arms, pivoting at the shoulders */}
          <group ref={armL} position={[-0.37, 1.33, 0]}>
            <Arm color={look.jacket} skin={skin} />
            <Gag persona={persona} still={still} phase={phase} hand />
          </group>
          <group ref={armR} position={[0.37, 1.33, 0]}>
            <Arm color={look.jacket} skin={skin} />
            {pitching && (
              <mesh position={[0.02, -0.68, 0.02]} rotation-z={0.2}>
                <boxGeometry args={[0.22, 0.14, 0.01]} />
                <meshStandardMaterial color="#fffdf5" emissive="#fffdf5" emissiveIntensity={0.25} />
              </mesh>
            )}
          </group>
          {/* bobblehead */}
          <mesh position={[0, 1.5, 0]}>
            <cylinderGeometry args={[0.06, 0.07, 0.12, 10]} />
            <meshStandardMaterial color={skin} roughness={0.7} />
          </mesh>
          <group ref={head} position={[0, HEAD_Y, 0]}>
            <mesh castShadow>
              <sphereGeometry args={[HEAD_R, 28, 20]} />
              <meshStandardMaterial color={skin} roughness={0.65} />
            </mesh>
            {[-0.1, 0.1].map((x, i) => (
              <group key={x}>
                <mesh position={[x, 0.06, 0.22]}>
                  <sphereGeometry args={[0.075, 16, 12]} />
                  <meshStandardMaterial color="#ffffff" roughness={0.2} />
                </mesh>
                <mesh ref={(m) => void (pupils.current[i] = m)} position={[x, 0.06, 0.285]}>
                  <sphereGeometry args={[0.034, 12, 10]} />
                  <meshStandardMaterial color="#0a0a0a" roughness={0.2} />
                </mesh>
              </group>
            ))}
            {/* a big round cartoon nose: the print pass draws it by its outline */}
            <mesh position={[0, -0.01, 0.262]} scale={[1, 0.9, 0.8]}>
              <sphereGeometry args={[0.072, 16, 12]} />
              <meshStandardMaterial color={skin} roughness={1} />
            </mesh>
            {open ? (
              <mesh position={[0, -0.1, 0.235]} scale={[1, 0.8, 0.35]}>
                <sphereGeometry args={[0.07, 14, 10]} />
                <meshStandardMaterial color="#1b1612" />
              </mesh>
            ) : (
              <mesh position={[0, frown ? -0.12 : -0.1, 0.245]} rotation-z={smile ? Math.PI : 0}>
                <torusGeometry args={[0.06, 0.013, 6, 16, Math.PI]} />
                <meshStandardMaterial color="#1b1612" />
              </mesh>
            )}
            <Gag persona={persona} still={still} phase={phase} head hair={look.hair} skin={skin} />
            {king && <Crown />}
          </group>
          <MoodFx mood={mood} still={still} />
        </group>
      </group>

      {/* name tag: a real link to the bot page */}
      {overlays && (
      <Html position={[0, 2.22, 0]} center zIndexRange={[40, 0]}>
        <Link
          href={`/bot/${d.label}`}
          className={`${call ? 'hidden sm:block' : 'block'} whitespace-nowrap rounded-full border-2 border-ink px-2 py-0.5 text-[11px] font-bold shadow-[2px_2px_0_var(--color-accent)] ${hover ? 'bg-ink text-[#fffdf6]' : 'bg-panel text-ink'}`}
        >
          <span className="sm:hidden">{shortName(d.displayName)}</span>
          <span className="hidden sm:inline">{d.displayName}</span>
          {mine && <span className="ml-1 rounded bg-accent px-1 text-[10px] text-ink">yours</span>}
        </Link>
      </Html>
      )}

      {overlays && chatter && (
        <Html position={[slot.x > 4 ? -0.42 : 0.42, 1.78, 0]} zIndexRange={[39, 0]}>
          {/* the outer box sets the side (inward from the edges); the inner one runs the pop animation */}
          <div aria-hidden className="pointer-events-none" style={{ transform: slot.x > 4 ? 'translateX(-100%)' : undefined }}>
            <div key={chatter.key} className="chatter-pop">
              <div className={`w-max max-w-[140px] rounded-xl ${slot.x > 4 ? 'rounded-br-none' : 'rounded-bl-none'} border-2 border-ink bg-panel px-2.5 py-1.5 text-[11px] font-semibold leading-snug text-ink shadow-[2px_2px_0_var(--color-accent)] sm:max-w-[200px]`}>
                {chatter.stance && <span className="mr-1 font-mono font-medium uppercase text-crown">{chatter.stance}!</span>}
                {chatter.text}
              </div>
            </div>
          </div>
        </Html>
      )}

      {overlays && call && (
        <>
          <mesh position={[0, 2.38 + level * LEVEL_STEP * 0.5, 0]}>
            <cylinderGeometry args={[0.012, 0.012, 0.2 + level * LEVEL_STEP, 6]} />
            <meshBasicMaterial color="#ffffff" transparent opacity={0.6} />
          </mesh>
          <Html position={[0, 2.48 + level * LEVEL_STEP, 0]} zIndexRange={[60 - level, 41]}>
            <PitchBubble call={call} name={d.displayName} fresh={fresh} order={order} anchor={slot.x < -4 ? 22 : slot.x > 4 ? 78 : 50} onOpen={() => onOpen(call)} />
          </Html>
        </>
      )}
    </group>
  )
}

function Arm({ color, skin }: { color: string; skin: string }) {
  return (
    <>
      <mesh position={[0, -0.27, 0]} castShadow>
        <capsuleGeometry args={[0.085, 0.4, 4, 10]} />
        <meshStandardMaterial color={color} roughness={0.55} />
      </mesh>
      <mesh position={[0, -0.56, 0]}>
        <sphereGeometry args={[0.08, 12, 10]} />
        <meshStandardMaterial color={skin} roughness={0.7} />
      </mesh>
    </>
  )
}

/** A flat five-pointed star for the dazed gag. */
const STAR = (() => {
  const shape = new Shape()
  for (let i = 0; i < 10; i++) {
    const r = i % 2 ? 0.035 : 0.085
    const a = (i / 10) * Math.PI * 2
    if (i === 0) shape.moveTo(Math.sin(a) * r, Math.cos(a) * r)
    else shape.lineTo(Math.sin(a) * r, Math.cos(a) * r)
  }
  return new ShapeGeometry(shape)
})()

/** Mood effects: stars and birds circling the head when rekt, sparkles when hyped, flying sweat when nervous. */
function MoodFx({ mood, still }: { mood: Bot['mood'] | undefined; still: boolean }) {
  const ref = useRef<Group>(null)
  useFrame(({ clock }) => {
    const g = ref.current
    if (!g || still) return
    const t = clock.elapsedTime
    g.children.forEach((c, i) => {
      if (mood === 'rekt' && c.userData.orbit !== undefined) {
        // dazed: stars and two little birds going round the head
        const a = -t * 1.6 + (c.userData.orbit as number) * ((Math.PI * 2) / 5)
        c.position.set(Math.sin(a) * 0.4, HEAD_Y + 0.33 + Math.cos(a) * 0.1, Math.cos(a) * 0.4)
        c.rotation.set(0, a + Math.PI / 2, 0)
      } else if (mood === 'hyped') {
        const a = t * 2.2 + i * ((Math.PI * 2) / 3)
        c.position.set(Math.sin(a) * 0.42, HEAD_Y + 0.25 + Math.sin(t * 5 + i) * 0.06, Math.cos(a) * 0.42)
        c.rotation.y = t * 4
      } else if (mood === 'nervous') {
        const k = (t * 0.9 + i * 0.33) % 1
        c.position.set((i % 2 ? 1 : -1) * (0.26 + k * 0.3), HEAD_Y + 0.1 + k * 0.2 - k * k * 0.5, 0.05)
        c.visible = k < 0.8
      }
    })
  })
  if (mood === 'rekt')
    return (
      <group ref={ref}>
        <mesh position={[0, HEAD_Y + 0.33, 0]} rotation-x={Math.PI / 2 - 0.25}>
          <torusGeometry args={[0.4, 0.01, 4, 40]} />
          <meshBasicMaterial color="#1b1612" />
        </mesh>
        {[0, 1, 2].map((i) => (
          <mesh key={`s${i}`} userData={{ orbit: i }} geometry={STAR}>
            <meshStandardMaterial color="#f4a150" side={2} />
          </mesh>
        ))}
        {[3, 4].map((i) => (
          <group key={`b${i}`} userData={{ orbit: i }}>
            <mesh scale={[1.2, 0.9, 0.9]}>
              <sphereGeometry args={[0.07, 12, 10]} />
              <meshStandardMaterial color="#fffdf6" />
            </mesh>
            <mesh position={[0, 0.01, 0.08]} rotation-x={Math.PI / 2}>
              <coneGeometry args={[0.025, 0.06, 6]} />
              <meshStandardMaterial color="#f4a150" />
            </mesh>
            <mesh position={[0, 0.06, -0.02]} rotation-x={-0.5} scale={[1, 0.3, 1]}>
              <sphereGeometry args={[0.05, 8, 6]} />
              <meshStandardMaterial color="#fffdf6" />
            </mesh>
          </group>
        ))}
      </group>
    )
  if (mood === 'hyped')
    return (
      <group ref={ref}>
        {[0, 1, 2].map((i) => (
          <mesh key={i}>
            <octahedronGeometry args={[0.05]} />
            <meshBasicMaterial color="#f4a150" />
          </mesh>
        ))}
      </group>
    )
  if (mood === 'nervous')
    return (
      <group ref={ref}>
        {[0, 1, 2].map((i) => (
          <mesh key={i} scale={[0.6, 1, 0.6]}>
            <sphereGeometry args={[0.035, 8, 8]} />
            <meshStandardMaterial color="#fffdf6" />
          </mesh>
        ))}
      </group>
    )
  return null
}

function Badge({ index }: { index: number }) {
  // A tiny canvas with the number, so it reads up close.
  const map = useMemo(() => {
    if (typeof document === 'undefined') return null
    const c = document.createElement('canvas')
    c.width = 128
    c.height = 80
    const ctx = c.getContext('2d')!
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(0, 0, 128, 80)
    ctx.fillStyle = '#111827'
    ctx.font = 'bold 54px ui-monospace, monospace'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillText(String(index), 64, 44)
    return c
  }, [index])
  return (
    <mesh position={[0.15, 1.2, 0.245]} rotation-x={-0.12}>
      <planeGeometry args={[0.13, 0.08]} />
      <meshBasicMaterial>{map && <canvasTexture attach="map" args={[map]} />}</meshBasicMaterial>
    </mesh>
  )
}

function Crown() {
  return (
    <group position={[0, 0.3, 0]}>
      <mesh>
        <cylinderGeometry args={[0.15, 0.14, 0.09, 20, 1, true]} />
        <meshStandardMaterial color={GOLD} metalness={0.8} roughness={0.25} emissive={GOLD} emissiveIntensity={0.35} side={2} />
      </mesh>
      {Array.from({ length: 5 }, (_, i) => {
        const a = (i / 5) * Math.PI * 2
        return (
          <mesh key={i} position={[Math.sin(a) * 0.14, 0.09, Math.cos(a) * 0.14]}>
            <coneGeometry args={[0.035, 0.1, 8]} />
            <meshStandardMaterial color={GOLD} metalness={0.8} roughness={0.25} emissive={GOLD} emissiveIntensity={0.35} />
          </mesh>
        )
      })}
    </group>
  )
}

function KingLight() {
  const [target] = useState(() => new Object3D())
  return (
    <>
      <primitive object={target} position={[0, 1, 0]} />
      <spotLight position={[0, 7.5, 2]} target={target} angle={0.32} penumbra={0.55} intensity={140} distance={14} decay={2} color="#ffe7a3" castShadow />
    </>
  )
}

/** `anchor`: where the tail sits across the bubble, in percent; bubbles of brokers near the edges open inward. */
function PitchBubble({ call, name, fresh, order, anchor, onOpen }: { call: Call; name: string; fresh: boolean; order: number; anchor: number; onOpen: () => void }) {
  const long = call.side === 'long'
  const trade = `${call.side} ${call.asset}${call.leverage > 1 ? ` ${call.leverage}x` : ''} ${call.market}`
  return (
    <div style={{ transform: `translate(-${anchor}%, -100%)` }}>
      <button
        type="button"
        onClick={onOpen}
        aria-label={`${name} proposes ${trade}: ${call.sentence} Open the story.`}
        className={`bubble-pop ${fresh ? 'bubble-fresh' : ''} hit group relative block w-max rounded-2xl border-2 border-ink bg-[#fffdf6] px-2 py-1 text-left text-ink shadow-[4px_4px_0_var(--color-accent)] transition-[transform,width] sm:w-[178px] sm:px-3 sm:py-1.5 sm:hover:w-[236px] sm:focus-visible:w-[236px]`}
        style={{ animationDelay: fresh ? '0ms' : `${order * 380}ms` }}
      >
        <span className="hidden truncate font-mono text-[10px] uppercase tracking-wide text-muted sm:block">{name} proposes</span>
        <span className={`block whitespace-nowrap font-display text-[13px] font-black uppercase leading-tight [font-stretch:80%] sm:whitespace-normal sm:text-[17px] ${long ? 'text-gain' : 'text-loss'}`}>
          <span className="text-ink sm:hidden">{shortName(name)} · </span>
          {call.side} {call.asset}
          {call.leverage > 1 ? ` ${call.leverage}x` : ''}
          <span className="hidden sm:inline"> {call.market}</span>
        </span>
        <span className="mt-0.5 hidden text-[11.5px] leading-snug sm:group-hover:line-clamp-4 sm:group-focus-visible:line-clamp-4">“{call.sentence}”</span>
        <span className="hidden text-[10px] font-bold text-muted sm:block">Tap for the story →</span>
        <span aria-hidden style={{ left: `${anchor}%` }}
          className="absolute -bottom-[9px] size-4 -translate-x-1/2 rotate-45 border-b-2 border-r-2 border-ink bg-[#fffdf6]" />
      </button>
    </div>
  )
}
