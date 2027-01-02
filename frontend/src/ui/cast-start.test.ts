// @vitest-environment happy-dom
// The sender's half of a start on a Chromecast (#4328), over a fake Cast API:
// what the site is told, and what the contract makes of it.
import {
  castStartOutcome,
  type CastHalf,
  type CastStart,
  type StartReport,
} from '@filmes/finder/playback-start'
import { startClock } from '@filmes/finder/start-intent'
import { afterEach, beforeEach, expect, it, vi } from 'vite-plus/test'
import { fakeCast } from '../../test/fake-cast'
import type { BrowserLink } from './browser-link'
import { casting, castLink } from './cast-link'
import { storyPlayer } from './player.fixture'
import { sending } from './sending'

type Told = Extract<StartReport, { mode: 'cast' }>

const viewer = { household: 'casa-do-bruno', person: 'bruno' }
const title = { film: 'tt9000101', details: undefined }
/** The TV's clock is this far from the page's. */
const TV_AHEAD = 3_600_000
let told: Told[]
let bodies: string[]
let codes: () => Response
beforeEach(() => {
  told = []
  bodies = []
  codes = () => Response.json({ code: 'one-time' })
  vi.useFakeTimers()
  Object.defineProperty(navigator, 'webdriver', {
    value: false,
    configurable: true,
  })
  vi.stubGlobal('fetch', async (_: string, { body }: { body: string }) => {
    const said = JSON.parse(body) as { start?: Told }
    if (!said.start) return codes()
    bodies.push(body)
    told.push(said.start)
    return new Response(null, { status: 204 })
  })
})
afterEach(() => {
  Reflect.deleteProperty(navigator, 'webdriver')
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

const pass = (ms: number) => vi.advanceTimersByTimeAsync(ms)
const settle = () => pass(0)
const after = (ms: number) => new Promise<void>((done) => setTimeout(done, ms))

/** What the server makes of the last report of the start, and of `receiver`. */
function outcome(receiver?: CastHalf) {
  expect(new Set(told.map(({ id }) => id)).size).toBe(1)
  const sender = told.at(-1)!.half as CastStart['sender']
  return castStartOutcome({ sender, ...(receiver && { receiver }) })
}

/** A page that casts a title. `finder`: what is on the TV answers as Finder
 * does, by a clock of its own. */
function page(cast = fakeCast(), finder: 'new' | 'old' | 'none' = 'new') {
  const received: number[] = []
  if (finder !== 'none')
    cast.device.hears = (message) => {
      const { type, start } = message as {
        type: string
        start?: { id: string; sent: number }
      }
      if (type === 'hello') cast.says({ type: 'idle' })
      if (type !== 'title') return
      received.push(startClock() + TV_AHEAD)
      if (finder === 'new')
        cast.says({ type: 'start', id: start!.id, sent: received.at(-1) })
      cast.says({ type: 'title', controller: 'site', answer: 'opening' })
    }
  const accepted: BrowserLink[] = []
  const through = castLink(viewer, cast.context, () => undefined)
  const hand = sending(
    viewer,
    { offer: () => undefined, show: () => undefined },
    through,
  )
  const send = () => {
    void hand.send(title, (link) => void accepted.push(link), 60_000)
  }
  /** The TV's half: a film that moves `ms` after the title came, and stays. */
  const films = (ms: number): CastHalf => {
    const at = received.at(-1)!
    return {
      events: [
        { type: 'picture', moving: true, at: at + ms },
        { type: 'sound', state: 'playing', at: at + ms },
        { type: 'seen', at: at + ms + 10_000 },
      ],
      got: [{ sent: told.at(-1)!.half.got ? sentAt(cast) : 0, received: at }],
    }
  }
  return { cast, hand, send, accepted, films }
}
const sentAt = (cast: ReturnType<typeof fakeCast>) =>
  (cast.last('title')!.start as { sent: number }).sent

it('a cold start counts from the TV that answered, in doubt since the window opened', async () => {
  const cast = fakeCast()
  cast.device.boots = after(3000)
  const { send, films } = page(cast)
  send()
  await pass(3000)
  expect(told).toHaveLength(1)
  expect(told[0]).toMatchObject({
    mode: 'cast',
    from: 'sender',
    sample: 'real',
    half: {
      doubtMs: 3000,
      events: [{ type: 'started', trigger: 'tv-selected' }],
    },
  })
  // Within eight seconds even of the window.
  expect(outcome(films(5000))).toMatchObject({
    verdict: 'passed',
    startMs: 5000,
    startByMs: 8000,
  })
  // Between the two nobody can say, and past the answer it is a miss.
  expect(outcome(films(5001))).toMatchObject({
    verdict: 'inconclusive',
    reason: 'unmeasured',
  })
  expect(outcome(films(8001))).toMatchObject({
    verdict: 'missed',
    reason: 'slow',
  })
})

it('with a session there already the tap is exact', async () => {
  const cast = fakeCast()
  cast.resume()
  const { send, films } = page(cast)
  send()
  await settle()
  expect(told[0]!.half).not.toHaveProperty('doubtMs')
  expect(told[0]!.half.events.at(-1)).toMatchObject({ trigger: 'play' })
  expect(outcome(films(8000))).toMatchObject({
    verdict: 'passed',
    startMs: 8000,
    startByMs: 8000,
  })
})

it('without the word that the session starts, the choice is before the session', async () => {
  const cast = fakeCast()
  cast.device.tells = false
  cast.device.boots = after(2000)
  const { send, films } = page(cast)
  send()
  await pass(2000)
  expect(outcome(films(1000))).toMatchObject({ startMs: 1000, startByMs: 3000 })
})

it('a window closed with no choice is no start', async () => {
  const cast = fakeCast()
  cast.device.refuses = 'cancel'
  cast.device.boots = after(20_000)
  const { hand, send } = page(cast)
  send()
  await pass(20_000)
  hand.rest()
  await settle()
  expect(told).toEqual([])
})

it('a launch that fails is one miss, however long the window was open', async () => {
  const cast = fakeCast()
  cast.device.refuses = 'session_error'
  cast.device.boots = after(60_000)
  const { send } = page(cast)
  send()
  await pass(60_000)
  expect(outcome()).toMatchObject({ verdict: 'missed', reason: 'connection' })
})

it('with no TV listed Chrome says the same of a window she closed: kept, and not judged', async () => {
  const cast = fakeCast()
  cast.device.refuses = 'session_error'
  cast.device.there = false
  const { send } = page(cast)
  send()
  await settle()
  expect(told[0]!.half.events).toMatchObject([
    { type: 'failed', why: 'connection' },
  ])
  expect(outcome()).toMatchObject({
    verdict: 'inconclusive',
    reason: 'unmeasured',
  })
})

it('a TV that never answers is a miss once, and still one when the wait ends', async () => {
  const { send, accepted } = page(fakeCast(), 'none')
  send()
  await pass(8001)
  expect(outcome()).toMatchObject({ verdict: 'missed', waiting: true })
  await pass(10_000)
  expect(accepted).toEqual([])
  expect(outcome()).toMatchObject({
    verdict: 'missed',
    reason: 'slow',
    cancelled: false,
  })
})

it('she gives up while the TV does not answer', async () => {
  const { hand, send } = page(fakeCast(), 'none')
  send()
  await pass(4000)
  hand.cancel()
  await settle()
  expect(outcome()).toMatchObject({
    verdict: 'missed',
    reason: 'cancelled',
    cancelled: true,
  })
})

it('she leaves the page while the receiver starts', async () => {
  const cast = fakeCast()
  cast.device.boots = after(5000)
  const { hand, send } = page(cast)
  send()
  await pass(2000)
  hand.rest()
  await pass(3000)
  expect(outcome()).toMatchObject({ verdict: 'missed', reason: 'cancelled' })
})

it.each([
  [403, 'refused'],
  [503, 'network'],
])('no code from the site, by a %i, is a miss: %s', async (status, reason) => {
  codes = () => new Response('{}', { status })
  const { send } = page()
  send()
  await settle()
  expect(outcome()).toMatchObject({ verdict: 'missed', reason })
})

async function busy(accept: boolean) {
  const cast = fakeCast()
  cast.device.boots = after(1000)
  const { hand, send, films } = page(cast)
  const finder = cast.device.hears!
  cast.device.hears = (message) => {
    if ((message as { type: string }).type === 'title')
      cast.says({ type: 'title', controller: 'site', answer: 'busy' })
    else finder(message)
  }
  send()
  await pass(1000)
  const first = cast.last('title')!.start as { id: string }
  await pass(30_000)
  cast.device.hears = finder
  if (accept) hand.answer(0)
  else hand.cancel()
  await settle()
  const report = told.at(-1)!
  expect(report?.id).toBe(first.id)
  const entries = report.timeline!.entries
  expect(entries.filter((e) => e.type === 'question')).toHaveLength(1)
  return { cast, first, entries, films }
}

it('accepting a busy TV keeps the play and times only the answer', async () => {
  const { cast, first, entries, films } = await busy(true)
  expect(cast.last('title')!.start).toMatchObject({ id: first.id })
  expect(entries.filter((e) => e.type === 'started').map((e) => e.at)).toEqual([
    0, 30_000,
  ])
  expect(outcome(films(8000))).toMatchObject({
    verdict: 'passed',
    startByMs: 8000,
  })
})

it('declining a busy TV closes the original play', async () => {
  const { entries } = await busy(false)
  expect(entries.slice(-2).map((e) => e.type)).toEqual(['cancelled', 'left'])
})

it('over what is on, the start is her answer', async () => {
  const cast = fakeCast()
  const { hand, send, films } = page(cast)
  const finder = cast.device.hears!
  let on = true
  cast.device.hears = (message) => {
    if (on && (message as { type: string }).type === 'hello')
      cast.says({ type: 'idle', loading: { film: 'tt9000102' } })
    else finder(message)
  }
  send()
  await pass(30_000)
  expect(told).toEqual([])
  on = false
  hand.answer(0)
  await settle()
  expect(told[0]!.half.events.at(-1)).toMatchObject({ trigger: 'play' })
  expect(outcome(films(8000))).toMatchObject({
    verdict: 'passed',
    startByMs: 8000,
  })
})

it('a receiver from before says nothing of its clock: the start is not judged', async () => {
  const cast = fakeCast()
  const { send, accepted } = page(cast, 'old')
  send()
  await settle()
  expect(accepted).toHaveLength(1)
  await pass(20_000)
  cast.says({ type: 'state', film: 'tt9000101', playing: true, generation: 1 })
  // Hours of film, and then the end of the session.
  await pass(7_200_000)
  cast.end()
  await settle()
  expect(outcome()).toMatchObject({ verdict: 'undecided' })
})

it('a session lost once the TV has the title is no failure of the TV, whose half decides', async () => {
  const cast = fakeCast()
  const { send, films } = page(cast)
  send()
  await pass(3000)
  cast.end()
  await settle()
  expect(outcome(films(5000))).toMatchObject({ verdict: 'passed' })
  expect(outcome(films(9000))).toMatchObject({
    verdict: 'missed',
    reason: 'slow',
  })
  // The sender alone proves nothing.
  expect(outcome()).toMatchObject({ verdict: 'undecided' })
})

it('a session that ends before the TV has the title is a miss', async () => {
  const cast = fakeCast()
  const { send } = page(cast, 'none')
  send()
  await pass(3000)
  cast.end()
  await settle()
  expect(outcome()).toMatchObject({ verdict: 'missed', reason: 'connection' })
})

it('a place that was not saved keeps the film here, and is a miss', async () => {
  const cast = fakeCast()
  const hand = casting(
    viewer,
    {
      now: () => ({
        ...title,
        player: {
          video: () => null,
          toTv: {
            ...storyPlayer.toTv,
            ready: () => true,
            hold: async () => undefined,
          },
        },
        tell: () => undefined,
      }),
      offer: () => undefined,
      show: () => undefined,
    },
    cast.context,
  )
  void hand.start()
  await settle()
  expect(outcome()).toMatchObject({ verdict: 'missed', reason: 'network' })
})

it('tells nothing of what plays, for whom or where', async () => {
  const { send } = page()
  send()
  await settle()
  const said = bodies.join()
  for (const body of bodies)
    expect(Object.keys(JSON.parse(body) as object)).toEqual(['start'])
  for (const secret of ['tt9000101', 'bruno', 'one-time', 'sala', 'session-'])
    expect(said).not.toContain(secret)
})
