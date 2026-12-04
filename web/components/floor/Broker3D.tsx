'use client'

// One real bot on the floor: a businessman from the team's people model, in a suit of the
// bot's own colour, in one of five poses, with its own skin, hair and tie. It stands still:
// a bot with a proposal gets a speech bubble, and the leader of the ranking wears a crown.
import { Html } from '@react-three/drei'
import { useThree } from '@react-three/fiber'
import Link from 'next/link'
import { useMemo, useState } from 'react'
import { Color } from 'three'
import type { Bot, Call } from '@/lib/api-types'
import { botLook, BUBBLE_Y, FIGURE, HOME_VIEW, TAG_POS, type BotLabels, type BrokerSlot } from '@/lib/floor'
import { PARTS, useFigures } from './People'
import { GOLD } from './textures'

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
  const index = Number(d.ens.records['degen-index'] ?? 0)
  const look = useMemo(() => botLook(index), [index])
  const figure = useFigures('near')[look.pose]
  const mood: Bot['mood'] | undefined = d.live?.mood
  const colors = useMemo(() => {
    // a tilted bot is red in the face
    const skin = new Color(look.skin)
    if (mood === 'tilted') skin.lerp(new Color('#d9342b'), 0.3)
    return { cloth: new Color(slot.color), skin, hair: new Color(look.hair), tie: new Color(look.tie), fixed: new Color('#ffffff') }
  }, [look, mood, slot.color])
  const facing = useMemo(() => Math.atan2(HOME_VIEW.pos[0] - slot.x, HOME_VIEW.pos[2] - slot.z) + look.turn, [slot.x, slot.z, look.turn])
  const [hover, setHover] = useState(false)
  // The labels live in the element that receives the canvas's pointer events. Given here from the
  // start: left to itself, a label first mounts in another element, moves when the canvas connects
  // its events, and can lose its content in the move (it then stays an empty box).
  const gl = useThree((state) => state.gl)
  const portal = useMemo(() => {
    const holder = gl.domElement.parentElement
    return { current: (holder?.parentElement ?? holder) as HTMLElement }
  }, [gl])

  return (
    <group position={[slot.x, 0, slot.z]}>
      {/* a ring in the bot's colour: a real bot, not scenery */}
      <mesh rotation-x={-Math.PI / 2} position={[0, 0.085, 0]}>
        <ringGeometry args={[0.52, 0.68, 40]} />
        <meshBasicMaterial color={slot.color} toneMapped={false} transparent opacity={hover ? 1 : 0.85} />
      </mesh>

      <group
        rotation-y={facing}
        scale={FIGURE}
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
        {PARTS.map((part) => (
          <mesh key={part} geometry={figure.parts[part]} castShadow={part === 'cloth' || part === 'skin'} receiveShadow>
            <meshStandardMaterial
              vertexColors
              color={colors[part]}
              roughness={part === 'cloth' ? 0.7 : part === 'fixed' ? 0.5 : 0.8}
              emissive={part === 'cloth' ? colors.cloth : '#000000'}
              emissiveIntensity={part === 'cloth' ? (hover ? 0.35 : 0.08) : 0}
            />
          </mesh>
        ))}
        {king && <Crown at={figure.crown} />}
      </group>

      {/* name tag: a real link to the bot page. At the feet; over the head on compact screens and for a bot at the back of a shared column */}
      {overlays && labels?.tag && (
        <Html portal={portal} position={labels.tag.overhead ? [0, BUBBLE_Y, 0] : [0, TAG_POS.y, TAG_POS.z]} zIndexRange={[40, 0]}>
          <div style={{ transform: labels.tag.overhead ? `translate(-${labels.tag.anchor}%, -100%)` : 'translate(-50%, -50%)' }}>
            <Link
              href={`/bot/${d.label}`}
              className={`hit relative flex items-center gap-1.5 whitespace-nowrap rounded-full border-2 border-ink px-2 py-0.5 text-[15px] leading-[1.25] font-bold ${hover ? 'bg-ink text-white' : 'bg-panel text-ink'}`}
              style={{ boxShadow: `2px 2px 0 ${slot.color}`, maxWidth: labels.tag.right - labels.tag.left - 4 }}
            >
              <span aria-hidden className="size-2 shrink-0 rounded-full" style={{ background: slot.color }} />
              <span className="truncate">{d.displayName}</span>
              {mine && <span className="rounded bg-accent px-1 text-[12px] text-white">yours</span>}
            </Link>
          </div>
        </Html>
      )}

      {overlays && call && labels?.bubble && (
        <Html portal={portal} position={[0, BUBBLE_Y, 0]} zIndexRange={[60, 41]}>
          <PitchBubble call={call} name={d.displayName} color={slot.color} fresh={fresh} order={order} anchor={labels.bubble.anchor} width={labels.bubble.right - labels.bubble.left - 6} onOpen={() => onOpen(call)} />
        </Html>
      )}
    </group>
  )
}

/** The crown of the King of Degenerates, on top of the head. */
function Crown({ at }: { at: [number, number, number] }) {
  return (
    <group position={[at[0], at[1] + 0.02, at[2]]}>
      <mesh>
        <cylinderGeometry args={[0.085, 0.08, 0.06, 20, 1, true]} />
        <meshStandardMaterial color={GOLD} metalness={0.3} roughness={0.35} emissive={GOLD} emissiveIntensity={0.4} side={2} />
      </mesh>
      {Array.from({ length: 5 }, (_, i) => {
        const a = (i / 5) * Math.PI * 2
        return (
          <mesh key={i} position={[Math.sin(a) * 0.08, 0.06, Math.cos(a) * 0.08]}>
            <coneGeometry args={[0.022, 0.07, 8]} />
            <meshStandardMaterial color={GOLD} metalness={0.3} roughness={0.35} emissive={GOLD} emissiveIntensity={0.4} />
          </mesh>
        )
      })}
    </group>
  )
}

/** `anchor`: where the tail sits across the bubble, in percent. */
function PitchBubble({ call, name, color, fresh, order, anchor, width, onOpen }: { call: Call; name: string; color: string; fresh: boolean; order: number; anchor: number; width: number; onOpen: () => void }) {
  const long = call.side === 'long'
  const trade = `${call.side} ${call.asset}${call.leverage > 1 ? ` ${call.leverage}x` : ''} ${call.market}`
  return (
    <div style={{ transform: `translate(-${anchor}%, -100%)` }}>
      <button
        type="button"
        onClick={onOpen}
        aria-label={`${name} proposes ${trade}: ${call.sentence} Open the story.`}
        className={`bubble-pop ${fresh ? 'bubble-fresh' : ''} hit relative block w-max rounded-2xl border-2 border-ink bg-white px-2 py-1 text-left text-ink sm:px-3 sm:py-1.5`}
        style={{ animationDelay: fresh ? '0ms' : `${order * 380}ms`, boxShadow: `4px 4px 0 ${color}`, maxWidth: width }}
      >
        <span className="hidden truncate font-mono text-[11px] uppercase leading-tight tracking-wide text-muted sm:block">{name} proposes</span>
        <span className={`block truncate font-display text-[15px] font-black uppercase leading-tight sm:whitespace-normal sm:text-[20px] ${long ? 'text-gain' : 'text-loss'}`}>
          <span className="text-ink sm:hidden">{name} · </span>
          {call.side} {call.asset}
          {call.leverage > 1 ? ` ${call.leverage}x` : ''}
          <span className="hidden sm:inline"> {call.market}</span>
        </span>
        <span className="hidden text-[13px] font-bold leading-tight text-muted sm:block">Tap for the story →</span>
        <span aria-hidden style={{ left: `${anchor}%` }} className="absolute -bottom-[9px] size-4 -translate-x-1/2 rotate-45 border-b-2 border-r-2 border-ink bg-white" />
      </button>
    </div>
  )
}
