'use client'

// One real bot on the floor: a bobblehead broker in a jacket of its own colour, with its badge
// number, its persona's hair, mismatched googly eyes and a face for its mood. It stands still:
// the joke is in how it looks. A bot with a proposal holds a ticket up and gets a speech bubble.
import { Html } from '@react-three/drei'
import Link from 'next/link'
import { useMemo, useState } from 'react'
import { Color } from 'three'
import type { Bot, Call } from '@/lib/api-types'
import { BUBBLE_Y, FIGURE, HOME_VIEW, LEVEL_PX, personaLook, shortName, skinTone, TAG_POS, type BotLabels, type BrokerSlot } from '@/lib/floor'
import { HeadGear } from './Gags'
import { GOLD } from './textures'

const HEAD_Y = 1.74
const HEAD_R = 0.27
const SUIT = '#1c2230'

// Where each pupil sits in its eye (left x, left y, right x, right y) and how big each eye is:
// cross-eyed, wall-eyed, one eye up... a different stare for each bot.
const STARES: { gaze: [number, number, number, number]; size: [number, number] }[] = [
  { gaze: [0.022, 0, -0.022, 0], size: [0.085, 0.07] },
  { gaze: [-0.02, 0.016, 0.02, -0.016], size: [0.07, 0.088] },
  { gaze: [0, 0.024, 0.018, -0.01], size: [0.08, 0.08] },
  { gaze: [0.02, -0.018, 0.02, -0.018], size: [0.09, 0.066] },
  { gaze: [-0.024, 0, 0, 0.024], size: [0.068, 0.084] },
  { gaze: [0, -0.022, 0, 0.022], size: [0.082, 0.074] },
]

type Props = {
  slot: BrokerSlot
  call: Call | undefined
  /** Where this bot's texts go on screen (lib/floor botLabels). */
  labels: BotLabels | undefined
  fresh: boolean
  order: number
  mine: boolean
  king: boolean
  overlays: boolean
  onOpen: (call: Call) => void
  onVisit: (label: string) => void
}

export function Broker3D({ slot, call, labels, fresh, order, mine, king, overlays, onOpen, onVisit }: Props) {
  const d = slot.degen
  const persona = String(d.persona.key)
  const look = personaLook(persona)
  const index = Number(d.ens.records['degen-index'] ?? 0)
  const mood: Bot['mood'] | undefined = d.live?.mood
  const skin = useMemo(() => (mood === 'tilted' ? new Color(skinTone(index)).lerp(new Color('#e5484d'), 0.4).getStyle() : skinTone(index)), [index, mood])
  const facing = useMemo(() => Math.atan2(HOME_VIEW.pos[0] - slot.x, HOME_VIEW.pos[2] - slot.z), [slot.x, slot.z])
  const stare = STARES[((index % STARES.length) + STARES.length) % STARES.length]!
  const [hover, setHover] = useState(false)
  const pitching = !!call

  const shouting = pitching || mood === 'hyped'
  const smile = mood === 'happy' || mood === 'calm'
  const frown = mood === 'rekt' || mood === 'tilted' || mood === 'nervous'
  // the pose says the mood: arms up when hyped, slumped when rekt, leaning when tilted
  const lean: [number, number, number] = mood === 'rekt' ? [0.24, 0, 0] : mood === 'tilted' ? [0, 0, 0.11] : [0, 0, 0]
  const headTilt: [number, number, number] = mood === 'rekt' ? [0.38, 0, 0] : [0, 0, ((index % 3) - 1) * 0.09]

  return (
    <group position={[slot.x, 0, slot.z]} scale={FIGURE}>
      {/* a ring in the bot's colour: a real bot, not scenery */}
      <mesh rotation-x={-Math.PI / 2} position={[0, 0.075, 0]}>
        <ringGeometry args={[0.48, 0.62, 40]} />
        <meshBasicMaterial color={slot.color} toneMapped={false} transparent opacity={hover ? 1 : 0.85} />
      </mesh>

      <group
        rotation-y={facing}
        position-y={hover ? 0.07 : 0}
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
        <group rotation={lean}>
          {[-0.12, 0.12].map((x) => (
            <group key={x}>
              <mesh position={[x, 0.42, 0]} castShadow>
                <capsuleGeometry args={[0.1, 0.5, 4, 10]} />
                <meshStandardMaterial color={SUIT} roughness={0.9} />
              </mesh>
              <mesh position={[x, 0.06, 0.06]} castShadow>
                <boxGeometry args={[0.17, 0.1, 0.32]} />
                <meshStandardMaterial color="#0d0f14" roughness={0.4} />
              </mesh>
            </group>
          ))}
          {/* trading jacket in the bot's own colour */}
          <mesh position={[0, 1.07, 0]} scale={[1.1, 1, 0.8]} castShadow>
            <capsuleGeometry args={[0.3, 0.42, 6, 16]} />
            <meshStandardMaterial color={slot.color} roughness={0.75} emissive={slot.color} emissiveIntensity={hover ? 0.3 : 0.06} />
          </mesh>
          <mesh position={[0, 1.25, 0.23]} rotation-x={-0.12}>
            <planeGeometry args={[0.16, 0.26]} />
            <meshBasicMaterial color="#ffffff" />
          </mesh>
          <mesh position={[0, 1.2, 0.24]} rotation-x={-0.12}>
            <boxGeometry args={[0.05, 0.22, 0.01]} />
            <meshStandardMaterial color={SUIT} />
          </mesh>
          <Badge index={index} />
          {/* arms, from the shoulders */}
          <group position={[-0.37, 1.33, 0]} rotation-z={mood === 'hyped' ? -2.5 : -0.12}>
            <Arm color={slot.color} skin={skin} />
          </group>
          <group position={[0.37, 1.33, 0]} rotation-z={pitching || mood === 'hyped' ? 2.6 : 0.12}>
            <Arm color={slot.color} skin={skin} />
            {pitching && (
              <mesh position={[0.02, -0.68, 0.02]} rotation-z={0.2}>
                <boxGeometry args={[0.22, 0.14, 0.01]} />
                <meshStandardMaterial color="#ffffff" emissive="#ffffff" emissiveIntensity={0.25} />
              </mesh>
            )}
          </group>
          {/* bobblehead */}
          <mesh position={[0, 1.5, 0]}>
            <cylinderGeometry args={[0.06, 0.07, 0.12, 10]} />
            <meshStandardMaterial color={skin} roughness={0.7} />
          </mesh>
          <group position={[0, HEAD_Y, 0]} rotation={headTilt}>
            <mesh castShadow>
              <sphereGeometry args={[HEAD_R, 28, 20]} />
              <meshStandardMaterial color={skin} roughness={0.65} />
            </mesh>
            {[-0.1, 0.1].map((x, i) => (
              <group key={x}>
                <mesh position={[x, 0.06, 0.22]}>
                  <sphereGeometry args={[stare.size[i]!, 16, 12]} />
                  <meshStandardMaterial color="#ffffff" roughness={0.2} />
                </mesh>
                <mesh position={[x + stare.gaze[i * 2]!, 0.06 + stare.gaze[i * 2 + 1]!, 0.22 + stare.size[i]! * 0.82]}>
                  <sphereGeometry args={[0.034, 12, 10]} />
                  <meshStandardMaterial color="#0a0a0a" roughness={0.2} />
                </mesh>
              </group>
            ))}
            {/* a big round cartoon nose */}
            <mesh position={[0, -0.01, 0.262]} scale={[1, 0.9, 0.8]}>
              <sphereGeometry args={[0.072, 16, 12]} />
              <meshStandardMaterial color={new Color(skin).multiplyScalar(0.9).getStyle()} roughness={0.8} />
            </mesh>
            {shouting ? (
              <mesh position={[0, -0.11, 0.232]} scale={[1.1, 0.85, 0.35]}>
                <sphereGeometry args={[0.07, 14, 10]} />
                <meshStandardMaterial color="#3a1014" />
              </mesh>
            ) : (
              <mesh position={[0, frown ? -0.13 : -0.1, 0.245]} rotation-z={smile ? Math.PI : 0}>
                <torusGeometry args={[0.06, 0.013, 6, 16, Math.PI]} />
                <meshStandardMaterial color="#3a1014" />
              </mesh>
            )}
            <HeadGear persona={persona} hair={look.hair} skin={skin} />
            {king && <Crown />}
          </group>
        </group>
      </group>

      {/* name tag: a real link to the bot page. At the feet; on compact screens over the head, when there is no bubble */}
      {overlays && labels?.tag && (
        <Html position={labels.tag.overhead ? [0, BUBBLE_Y, 0] : [0, TAG_POS.y, TAG_POS.z]} zIndexRange={[40, 0]}>
          <div style={{ transform: labels.tag.overhead ? `translate(-${labels.tag.anchor}%, -100%)` : 'translate(-50%, -50%)' }}>
            <Link
              href={`/bot/${d.label}`}
              className={`hit relative flex items-center gap-1.5 whitespace-nowrap rounded-full border-2 border-ink px-2 py-0.5 text-[11px] font-bold ${hover ? 'bg-ink text-white' : 'bg-panel text-ink'}`}
              style={{ boxShadow: `2px 2px 0 ${slot.color}`, maxWidth: labels.tag.right - labels.tag.left - 4 }}
            >
              <span aria-hidden className="size-2 shrink-0 rounded-full" style={{ background: slot.color }} />
              <span className="truncate">{labels.tag.short ? shortName(d.displayName) : d.displayName}</span>
              {mine && <span className="rounded bg-accent px-1 text-[10px] text-white">yours</span>}
            </Link>
          </div>
        </Html>
      )}

      {overlays && call && labels?.bubble && (
        <Html position={[0, BUBBLE_Y, 0]} zIndexRange={[60 - labels.bubble.level, 41]}>
          <PitchBubble call={call} name={d.displayName} color={slot.color} fresh={fresh} order={order} anchor={labels.bubble.anchor} lift={labels.bubble.level * LEVEL_PX} width={labels.bubble.right - labels.bubble.left - 6} onOpen={() => onOpen(call)} />
        </Html>
      )}
    </group>
  )
}

function Arm({ color, skin }: { color: string; skin: string }) {
  return (
    <>
      <mesh position={[0, -0.27, 0]} castShadow>
        <capsuleGeometry args={[0.085, 0.4, 4, 10]} />
        <meshStandardMaterial color={color} roughness={0.75} />
      </mesh>
      <mesh position={[0, -0.56, 0]}>
        <sphereGeometry args={[0.08, 12, 10]} />
        <meshStandardMaterial color={skin} roughness={0.7} />
      </mesh>
    </>
  )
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
        <meshStandardMaterial color={GOLD} metalness={0.3} roughness={0.35} emissive={GOLD} emissiveIntensity={0.35} side={2} />
      </mesh>
      {Array.from({ length: 5 }, (_, i) => {
        const a = (i / 5) * Math.PI * 2
        return (
          <mesh key={i} position={[Math.sin(a) * 0.14, 0.09, Math.cos(a) * 0.14]}>
            <coneGeometry args={[0.035, 0.1, 8]} />
            <meshStandardMaterial color={GOLD} metalness={0.3} roughness={0.35} emissive={GOLD} emissiveIntensity={0.35} />
          </mesh>
        )
      })}
    </group>
  )
}

/** `anchor`: where the tail sits across the bubble, in percent. `lift`: pixels a second-level bubble stands above the first. */
function PitchBubble({ call, name, color, fresh, order, anchor, lift, width, onOpen }: { call: Call; name: string; color: string; fresh: boolean; order: number; anchor: number; lift: number; width: number; onOpen: () => void }) {
  const long = call.side === 'long'
  const trade = `${call.side} ${call.asset}${call.leverage > 1 ? ` ${call.leverage}x` : ''} ${call.market}`
  return (
    <div style={{ transform: `translate(-${anchor}%, calc(-100% - ${lift}px))` }}>
      <button
        type="button"
        onClick={onOpen}
        aria-label={`${name} proposes ${trade}: ${call.sentence} Open the story.`}
        className={`bubble-pop ${fresh ? 'bubble-fresh' : ''} hit relative block w-max rounded-2xl border-2 border-ink bg-white px-2 py-1 text-left text-ink sm:px-3 sm:py-1.5`}
        style={{ animationDelay: fresh ? '0ms' : `${order * 380}ms`, boxShadow: `4px 4px 0 ${color}`, maxWidth: width }}
      >
        <span className="hidden truncate font-mono text-[10px] uppercase tracking-wide text-muted sm:block">{name} proposes</span>
        <span className={`block truncate font-display text-[13px] font-black uppercase leading-tight [font-stretch:80%] sm:whitespace-normal sm:text-[16px] ${long ? 'text-gain' : 'text-loss'}`}>
          <span className="text-ink sm:hidden">{shortName(name)} · </span>
          {call.side} {call.asset}
          {call.leverage > 1 ? ` ${call.leverage}x` : ''}
          <span className="hidden sm:inline"> {call.market}</span>
        </span>
        <span className="hidden text-[10px] font-bold text-muted sm:block">Tap for the story →</span>
        {/* the tail, and for a second-level bubble the line down to its bot */}
        {lift > 0 && <span aria-hidden style={{ left: `${anchor}%`, height: lift, background: color }} className="absolute top-full w-[3px] -translate-x-1/2" />}
        <span aria-hidden style={{ left: `${anchor}%` }} className="absolute -bottom-[9px] size-4 -translate-x-1/2 rotate-45 border-b-2 border-r-2 border-ink bg-white" />
      </button>
    </div>
  )
}
