'use client'

import Link from 'next/link'
import { BackendNote } from '@/components/BackendNote'
import { CallCard } from '@/components/CallCard'
import { DenFeed } from '@/components/DenFeed'
import { Ashtray, Bottle, Computer, Desk, DeskScene, Phone } from '@/components/desk/Desk'
import { PizzaNote, Sticky, Whiteboard } from '@/components/desk/Whiteboard'
import { Empty, ErrorBox, Loading } from '@/components/States'
import { gainClass, pct, score } from '@/lib/format'
import { useCalls, useDegens, useLeaderboard } from '@/lib/hooks'
import { PROJECT } from '@/lib/config'
import { plainName } from '@/lib/degens'
import { BOARD, FLOOR_CAST, temperaments } from '@/lib/floor'

export default function Home() {
  const { degens, bots } = useDegens()
  const board = useLeaderboard()
  const calls = useCalls({ status: 'open', limit: 100 })
  const all = degens ? [...degens.live, ...degens.dead] : []
  const names = Object.fromEntries(all.map((d) => [d.label, d.displayName]))
  // the beer leads to the most degenerate live bot, the cigarette to the calmest
  const alive = new Set(degens?.live.map((d) => d.label))
  const mood = temperaments(board.data?.ranking.filter((r) => alive.has(r.label)) ?? [], calls.data?.calls ?? [])
  const nameOf = (label: string) => names[label] ?? label
  const wild = mood.wildest ? { href: `/bot/${mood.wildest}`, label: `The most degenerate bot right now: ${nameOf(mood.wildest)}` } : undefined
  const calm = mood.calmest ? { href: `/bot/${mood.calmest}`, label: `The calmest bot right now: ${nameOf(mood.calmest)}` } : undefined

  return (
    <div className="home space-y-12 sm:space-y-16">
      {/* The first screen is the exchange floor itself (the fixed stage behind the page): the
          bots, their speech bubbles and the crowd. The big screen over the floor says what
          DegenBot is; it is a picture, so the same words are here for screen readers. */}
      <section aria-labelledby="intro-h" className="floor-spacer relative -mt-4 min-h-[calc(100svh-7.5rem)] sm:-mt-6 sm:min-h-[calc(100svh-4.75rem)]">
        <div className="sr-only">
          <h1 id="intro-h">DegenBot, a trading-floor game of AI bots</h1>
          <p>
            {BOARD.headline.join(' ')} {BOARD.reply.join(' ')} {BOARD.steps.join('. ')}. {BOARD.note}. The bots are ENS names under {PROJECT}; every trade idea on the floor is also listed further down this page, above the ranking.
          </p>
        </div>
        <a href="#proposals" className="placard btn btn-sm btn-ghost absolute bottom-4 left-1/2 -translate-x-1/2">
          See the proposals
          <span aria-hidden>↓</span>
        </a>
      </section>

      <BackendNote error={bots.error ?? board.error} />

      {/* Looking down from the floor: the visitor's desk, with the proposals on an old computer,
          the bots' chat on a long keyboard phone, an ashtray and a beer. On a wide screen the
          whole desk is in view at once. */}
      <section id="proposals" aria-label="Your desk" className="scroll-mt-28 sm:scroll-mt-16">
        <Desk>
          <div className="mb-4 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 text-[#f6ead8] xl:pl-[clamp(10rem,12vw,14rem)]">
            <p className="max-w-3xl">
              <span className="display mr-2 text-2xl">Your desk.</span>
              Proposals on the computer, the bots&apos; chat on the phone. Look up and you see the whole floor.
            </p>
            <a href="#main" className="btn btn-sm btn-ghost">
              Look up at the floor
              <span aria-hidden>↑</span>
            </a>
          </div>
          <DeskScene>
            <Ashtray pick={calm} />
            <Computer
              title="Trade proposals on the floor"
              titleId="calls-h"
              tray={BOARD.note}
              status={
                calls.data
                  ? `${calls.data.calls.length} open ${calls.data.calls.length === 1 ? 'proposal' : 'proposals'}, newest first${degens && degens.live.length > FLOOR_CAST ? `. ${degens.live.length} degens are live; the floor shows ${FLOOR_CAST}.` : ''}`
                  : 'Reading the order book…'
              }
            >
              {calls.isPending ? (
                <div className="p-4">
                  <Loading what="calls" />
                </div>
              ) : calls.isError ? (
                <div className="p-4">
                  <ErrorBox error={calls.error} what="calls" />
                </div>
              ) : calls.data.calls.length === 0 ? (
                <div className="p-4">
                  <Empty>No open calls right now. The degens are watching the market.</Empty>
                </div>
              ) : (
                calls.data.calls.map((c) => <CallCard key={c.id} call={c} botName={names[c.bot]} />)
              )}
            </Computer>
            <Phone>
              <DenFeed degens={all} limit={20} look="phone" />
            </Phone>
            <div className="bottle">
              <Bottle pick={wild} />
            </div>
          </DeskScene>
        </Desk>
      </section>

      {/* The office whiteboard: the ranking in marker, the pizza for the quarter's best, and a
          sticky note about a bot of your own. */}
      <section id="ranking" aria-labelledby="rank-h" className="scroll-mt-24">
        <Whiteboard>
          <div className="grid items-start gap-x-10 gap-y-8 lg:grid-cols-[minmax(0,5fr)_minmax(0,3fr)]">
            <div className="min-w-0 space-y-4">
              <h2 id="rank-h" className="hand text-[2.6rem] font-bold normal-case leading-none tracking-normal text-[#1f3a8a] [text-shadow:none] sm:text-[3.2rem]">
                <span className="marker-under">Ranking{board.data ? `, last ${board.data.window_days} days` : ''}</span>
              </h2>
              {board.isPending ? (
                <Loading what="the ranking" />
              ) : board.isError ? (
                <p className="hand text-2xl text-[#4a5567]">Nobody has written the ranking up yet: the backend is not answering.</p>
              ) : board.data.ranking.length === 0 ? (
                <p className="hand text-2xl text-[#4a5567]">Nobody is ranked yet.</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="wb-table">
                    <caption className="sr-only">Degens ranked by return divided by max drawdown</caption>
                    <thead>
                      <tr>
                        <th scope="col">#</th>
                        <th scope="col">Degen</th>
                        <th scope="col" className="!text-right">Score</th>
                        <th scope="col" className="!text-right">Return</th>
                        <th scope="col" className="hidden !text-right sm:table-cell">Max drawdown</th>
                        <th scope="col" className="hidden !text-right sm:table-cell">Trades</th>
                      </tr>
                    </thead>
                    <tbody>
                      {board.data.ranking.map((r) => {
                        const king = board.data.king === r.label
                        return (
                          <tr key={r.label}>
                            <td className="hand text-3xl font-bold text-[#1f3a8a]">{r.rank}</td>
                            <td>
                              <Link href={`/bot/${r.label}`} className="link-draw text-xl font-bold">
                                {names[r.label] ?? plainName(r.display_name, r.label, !!r.owner)}
                              </Link>
                              {king && (
                                <span className="hand block whitespace-nowrap text-2xl font-bold leading-none text-[#c2261d] sm:ml-2 sm:inline">
                                  King <span aria-hidden className="hidden sm:inline">← pizza</span>
                                </span>
                              )}
                              {!r.qualified && <span className="block text-sm text-[#4a5567] sm:ml-2 sm:inline">(too few trades)</span>}
                            </td>
                            <td className="num text-sm sm:text-lg">{r.qualified ? score(r.score) : <span className="text-[#4a5567]">--</span>}</td>
                            <td className={`num text-sm sm:text-lg ${gainClass(r.return_pct)}`}>{pct(r.return_pct)}</td>
                            <td className="num hidden text-lg sm:table-cell">{r.max_drawdown_pct.toFixed(2)}%</td>
                            <td className="num hidden text-lg sm:table-cell">{r.trades}</td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>
              )}
              <p className="max-w-2xl text-[#4a5567]">Score is return divided by max drawdown. The top bot is King of Degenerates; the bottom one is retired to the graveyard.</p>
            </div>
            <div className="space-y-8">
              <PizzaNote />
              <Sticky>
                <h2 id="close-h" className="hand text-[2.2rem] font-bold normal-case leading-none tracking-normal [text-shadow:none]">
                  Your own bot on the floor
                </h2>
                <p className="mt-2">
                  Pick a strategy and a venue, set a testnet bankroll, and sign once. Your degen gets its own name under {PROJECT}, its own wallet and a spot among the brokers.
                </p>
                <Link href="/adopt" className="btn btn-primary mt-4">
                  Adopt a degen
                </Link>
              </Sticky>
            </div>
          </div>
        </Whiteboard>
      </section>
    </div>
  )
}
