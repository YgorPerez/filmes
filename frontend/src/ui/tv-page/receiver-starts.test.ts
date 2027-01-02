// @vitest-environment happy-dom
import { playbackClock } from '../../../test/playback-clock'
// A whole start on a Chromecast (#4328): the page that sends the title and the
// receiver that plays it, each with its own clock and messages that take time
// between them, joined as the server joins what the two told.
import {
  castStartOutcome,
  type CastHalf,
  type CastStart,
  type StartReport,
} from '@filmes/finder/playback-start'
import app from '../../../../packages/finder/app-version.json'
import { afterEach, beforeEach, expect, test, vi } from 'vite-plus/test'
import { latestCode } from '@filmes/finder/playback-code'
import { fakeCast, fakeReceiver } from '../../../test/fake-cast'
import type { BrowserLink } from '../browser-link'
import { castLink } from '../cast-link'
import { BREAKS, PARTS, saidOfIt } from '../breaking-start.fixture'
import { film as watched } from '../film-props.fixture'
import { filmingVideo } from '../filming-video.fixture'
import { sending } from '../sending'
import { castTv } from './cast'
import { VideoPlayer } from './player'
import { readMessages } from './words'

/** The TV's clock is this far behind the page's. */
const BEHIND = 2_600_000
/** A message takes this long, either way. */
const LAG = 100
const RESOLVER_MS = 1000

type Body = Record<string, unknown>
type Told = Extract<StartReport, { mode: 'cast' }>

beforeEach(() => {
  playbackClock()
  vi.spyOn(console, 'warn').mockReturnValue(undefined)
  Object.defineProperty(navigator, 'webdriver', {
    value: false,
    configurable: true,
  })
})
afterEach(() => {
  Reflect.deleteProperty(navigator, 'webdriver')
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

/** Both run here by one clock: what the TV says of its own is moved. */
const byItsClock = ({ half, ...report }: Told) =>
  ({
    ...report,
    half: {
      events: half.events.map((event) => ({
        ...event,
        at: event.at - BEHIND,
        ...(event.type === 'stage' && { from: event.from - BEHIND }),
      })),
      ...(half.got && {
        got: half.got.map(({ sent, received }) => ({
          // Of a start of its own, both ends are here.
          sent: sent === received ? sent - BEHIND : sent,
          received: received - BEHIND,
        })),
      }),
    },
  }) as Told

/** `boots`: how long she chooses and the TV starts. `deaf`: what the TV
 * answers to a title does not get to the page. */
function casts({
  boots = 0,
  deaf = false,
  resolver,
}: {
  boots?: number
  deaf?: boolean
  resolver?: (body: Body) => { status: number; body: object }
} = {}) {
  const told: Told[] = []
  const asked: string[] = []
  const site = { down: false }
  vi.stubGlobal('fetch', async (_: string, { body }: { body: string }) => {
    const { start } = JSON.parse(body) as { start?: Told }
    if (!start) return Response.json({ code: 'one-time' })
    told.push(start)
    return new Response(null, { status: 204 })
  })
  const cast = fakeCast()
  if (boots) cast.device.boots = new Promise((done) => setTimeout(done, boots))
  const { says } = cast
  cast.says = (message) => {
    const said = message as { type: string; sent: number }
    const moved =
      said.type === 'start' ? { ...said, sent: said.sent - BEHIND } : said
    if (deaf && ['start', 'title', 'state'].includes(said.type)) return
    setTimeout(() => says(moved), LAG)
  }
  const { context, on } = fakeReceiver(cast)
  const screen = filmingVideo()
  screen.film.opens = true
  const answers: Record<string, (body: Body) => unknown> = {
    receber: () => ({
      household: 'casa-do-bruno',
      name: 'Casa',
      playback: true,
      profiles: [
        { person: 'bruno', name: 'Bruno', playbackProfile: watched.profile },
      ],
    }),
    posicao: ({ position = 0 }) => ({ position, revisions: [1] }),
    legendas: () => ({ subtitles: [] }),
    transmitir: () => [],
  }
  async function resolveFile(body: Body) {
    await new Promise((done) => setTimeout(done, RESOLVER_MS))
    const next = Number(body.from) + 1
    const found = resolver?.(body) ?? {
      status: 200,
      body: { url: `https://link.example/${next}`, next },
    }
    return Response.json(found.body, { status: found.status })
  }
  const request = async (url: string, init: RequestInit) => {
    const action = url.replace('/api/tv/', '')
    const body = JSON.parse(init.body as string) as Body
    asked.push(body.start ? 'inicio' : action)
    if (body.start && site.down) return new Response(null, { status: 503 })
    if (body.start) told.push(byItsClock(body.start as Told))
    if (action !== 'resolver')
      return Response.json(answers[action]?.(body) ?? {})
    return resolveFile(body)
  }
  castTv({
    readMessages,
    context,
    player: new VideoPlayer(screen.video, document.createElement('span')),
    show: { casting: () => undefined, stage: () => undefined },
    dress: () => undefined,
    request: request as typeof fetch,
  })
  cast.device.hears = (message) => {
    // Cast serializes at send time, dropping undefined fields on the wire.
    const sent = JSON.stringify(message)
    setTimeout(() => on.hears(JSON.parse(sent) as object, 'sender'), LAG)
  }
  const accepted: BrowserLink[] = []
  const hand = sending(
    { household: 'casa-do-bruno', person: 'bruno' },
    { offer: () => undefined, show: () => undefined },
    castLink(
      { household: 'casa-do-bruno', person: 'bruno' },
      cast.context,
      () => undefined,
    ),
  )
  return {
    ...screen,
    cast,
    on,
    hand,
    told,
    asked,
    site,
    accepted,
    send: (more: object = {}) =>
      void hand.send(
        { film: 'tt9000101', details: undefined, ...more },
        (link) => void accepted.push(link),
        60_000,
      ),
    last: (type: string) => on.said.findLast((m) => m.type === type),
    /** What each start came to, in order. */
    starts: () =>
      [...new Set(told.map(({ id }) => id))].map((id) => {
        const of = (from: string) =>
          told.findLast((each) => each.id === id && each.from === from)?.half
        const sender = of('sender') as CastStart['sender'] | undefined
        const receiver = of('receiver') as CastHalf | undefined
        const { trigger } =
          sender?.events.find((event) => event.type === 'started') ?? {}
        const joined = sender && castStartOutcome({ sender, receiver })
        return { trigger, sender: !!sender, receiver: !!receiver, ...joined }
      }),
  }
}

test('two clocks and one start: from the choice of the TV to ten steady seconds', async () => {
  const { send, run, starts, told, asked } = casts({ boots: 2000 })
  send()
  await run(16_000)
  const [start, ...others] = starts()
  expect(others).toEqual([])
  expect(start).toMatchObject({ trigger: 'tv-selected', verdict: 'passed' })
  // One second of search and four messages, and at most the window too.
  expect(start!.startMs).toBeGreaterThanOrEqual(1000)
  expect(start!.startMs).toBeLessThan(2000)
  expect(start!.startByMs! - start!.startMs!).toBeGreaterThanOrEqual(2000)
  expect(start!.startByMs! - start!.startMs!).toBeLessThan(2300)
  expect(asked.filter((action) => action === 'inicio')).toHaveLength(3)
  const said = JSON.stringify(told)
  for (const secret of ['tt9000101', 'bruno', 'link.example', 'one-time'])
    expect(said).not.toContain(secret)
})

test('a TV that waits past eight seconds is a miss, once', async () => {
  const { send, run, starts, film, video } = casts()
  film.opens = false
  send()
  await run(10_000)
  expect(starts()).toMatchObject([{ verdict: 'missed', waiting: true }])
  video.dispatchEvent(new Event('loadedmetadata'))
  video.dispatchEvent(new Event('canplay'))
  await run(12_000)
  expect(starts()).toMatchObject([{ verdict: 'missed', reason: 'slow' }])
})

test('a copy that does not open and the next one are one start', async () => {
  const { send, run, starts, video, film } = casts()
  film.opens = false
  send()
  await run(2000)
  film.opens = true
  video.dispatchEvent(new Event('error'))
  await run(14_000)
  expect(starts()).toMatchObject([{ verdict: 'passed', retries: 1 }])
  expect(starts()[0]!.startMs).toBeGreaterThan(2000)
})

test('a film that freezes within the ten seconds is a miss', async () => {
  const { send, run, starts, film } = casts()
  send()
  await run(4000)
  film.goes = film.picture = film.sound = false
  await run(3000)
  expect(starts()).toMatchObject([{ verdict: 'missed', reason: 'stalled' }])
})

test('a freeze the TV told while the site was down gets there later', async () => {
  const { send, run, starts, film, site } = casts()
  send()
  await run(4000)
  site.down = true
  film.goes = film.picture = film.sound = false
  await run(5000)
  expect(starts()).toMatchObject([{ verdict: 'undecided' }])
  site.down = false
  await run(15_000)
  expect(starts()).toMatchObject([{ verdict: 'missed', reason: 'stalled' }])
})

test.each(PARTS)(
  'the TV plays the title when the measuring breaks in %s',
  async (part) => {
    const { send, run, film, video, last, starts } = casts()
    BREAKS[part]!(video)
    send()
    await run(14_000)
    expect(last('state')).toMatchObject({ playing: true })
    expect(film.paused).toBe(false)
    expect(video.currentTime).toBeGreaterThan(10)
    const verdict = part === 'closing' ? 'passed' : 'inconclusive'
    expect(starts()).toMatchObject([{ verdict }])
    expect(saidOfIt().length).toBeLessThanOrEqual(1)
  },
)

test.each(['addEventListener', 'removeEventListener', 'setTimeout'] as const)(
  "the title goes to the TV when %s breaks the sender's measuring",
  async (part) => {
    const { send, run, film, video } = casts()
    const real = globalThis[part] as (...asked: unknown[]) => unknown
    vi.stubGlobal(part, (...asked: unknown[]) => {
      const late = part === 'setTimeout' && asked[1] === 8001
      if (late || asked[0] === 'pagehide') throw new Error('secret')
      return real(...asked)
    })
    send()
    await run(14_000)
    expect(film.paused).toBe(false)
    expect(video.currentTime).toBeGreaterThan(10)
  },
)

test('a page that closes once the TV answered takes nothing from the start', async () => {
  const { send, run, starts, hand, cast, accepted } = casts()
  send()
  await run(1000)
  expect(accepted).toHaveLength(1)
  hand.rest()
  dispatchEvent(new Event('pagehide'))
  // Another page of hers comes back to the session.
  cast.device.hears!({ type: 'hello' })
  await run(14_000)
  expect(starts()).toMatchObject([{ verdict: 'passed', cancelled: false }])
})

test('a page that closes before the TV answered leaves no most: never a pass', async () => {
  const { send, run, starts, cast } = casts({ deaf: true })
  send()
  await run(300)
  expect(cast.last('title')).toBeDefined()
  dispatchEvent(new Event('pagehide'))
  await run(13_000)
  const [start, ...others] = starts()
  expect(others).toEqual([])
  expect(start).toMatchObject({
    sender: true,
    receiver: true,
    verdict: 'inconclusive',
    reason: 'unmeasured',
  })
  expect(start!.startByMs).toBeUndefined()
})

test('stopping the TV while it waits is one cancellation, told before the grant ends', async () => {
  const { send, run, starts, accepted, on, film, asked } = casts()
  film.opens = false
  send()
  await run(3000)
  accepted[0]!.link.release()
  on.event('shutdown')
  await run(1000)
  expect(starts()).toMatchObject([
    { verdict: 'missed', reason: 'cancelled', cancelled: true },
  ])
  expect(asked.lastIndexOf('inicio')).toBeLessThan(asked.indexOf('sair'))
})

test.each(['ended', 'left'])(
  'the Cast receiver reports %s once before closing the stage',
  async (terminal) => {
    const { send, run, video, film, told, on } = casts()
    send()
    await run(14000)
    if (terminal === 'ended') {
      film.paused = true
      video.dispatchEvent(new Event('ended'))
    } else on.event('shutdown')
    await run(1000)
    const endings = told
      .filter((r) => r.from === 'receiver')
      .flatMap(
        (r) =>
          r.timeline?.entries.filter(
            (e) => e.type === 'ended' || e.type === 'left',
          ) ?? [],
      )
    expect(endings.map((e) => e.type)).toEqual([terminal])
  },
)

test('the next episode begins on the TV, which tells both halves exactly', async () => {
  const { send, run, starts, on, last, told } = casts({
    resolver: ({ from, episode }) => ({
      status: 200,
      body: {
        url: `https://link.example/${String(episode)}`,
        next: Number(from) + 1,
        nextEpisode: {
          episode: 'tt9050705',
          season: 2,
          number: 2,
          code: 'T2:E2',
        },
      },
    }),
  })
  send({ episode: { episodeId: 'tt9050704', season: 2, episode: 1, code: '' } })
  await run(13_000)
  on.hears({ ...last('state'), type: 'next' })
  await run(13_000)
  const [first, second, ...others] = starts()
  expect(others).toEqual([])
  expect(first).toMatchObject({ trigger: 'tv-selected', verdict: 'passed' })
  expect(second).toMatchObject({ trigger: 'play', verdict: 'passed' })
  expect(second!.startByMs).toBe(second!.startMs)
  expect((await latestCode('bruno'))?.code).toBe(told.at(-1)!.id)
  expect(told.every(({ version }) => version === app.code)).toBe(true)
})

test('with only cinema recordings left there is no source, and the one she picks is a start of the TV', async () => {
  const sourceDetails = [{ next: 1, camera: true, resolution: 1080 }]
  let picked = false
  const { send, run, starts, on, last } = casts({
    resolver: () =>
      picked
        ? {
            status: 200,
            body: { url: 'https://link.example/1', next: 1, sourceDetails },
          }
        : {
            status: 404,
            body: { error: 'no_source', cameraOnly: true, sourceDetails },
          },
  })
  send()
  await run(3000)
  expect(starts()).toMatchObject([
    { trigger: 'tv-selected', verdict: 'missed', reason: 'no-source' },
  ])
  // She thinks for a while, which is no wait.
  await run(20_000)
  picked = true
  const { loading } = last('idle') as unknown as {
    loading: { choices: string[] }
  }
  on.hears({ type: 'choose', value: loading.choices[0] })
  await run(13_000)
  const [first, second, ...others] = starts()
  expect(others).toEqual([])
  expect(first).toMatchObject({ verdict: 'missed', reason: 'no-source' })
  expect(second).toMatchObject({
    trigger: 'file-confirmed',
    verdict: 'passed',
  })
  expect(second!.startByMs).toBe(second!.startMs)
})

test('a title from a page of before is told by the TV alone, and never judged', async () => {
  const { run, starts, on } = casts()
  on.hears({ type: 'title', code: 'one-time', film: 'tt9000101', position: 0 })
  await run(13_000)
  expect(starts()).toMatchObject([{ sender: false, receiver: true }])
})

test('a preparation retry keeps the sender code and starts timing at the receiver answer', async () => {
  let pending = true
  const { send, on, run, told, starts } = casts({
    resolver: () =>
      pending
        ? {
            status: 409,
            body: { error: 'preparing', fileId: 'de', unknown: true },
          }
        : { status: 200, body: { url: 'https://link.example/1', next: 1 } },
  })
  send()
  await run(12000)
  pending = false
  on.hears({ type: 'choose', value: 'Tentar novamente' })
  await run(14000)
  expect(starts()).toMatchObject([
    { sender: true, receiver: true, verdict: 'passed' },
  ])
  expect(starts()[0]!.startMs).toBeLessThan(2000)
  expect(starts()[0]!.startByMs).toBe(starts()[0]!.startMs)
  const entries = told.findLast((r) => r.from === 'receiver')?.timeline?.entries
  expect(entries?.filter((e) => e.type === 'started')).toHaveLength(2)
})
