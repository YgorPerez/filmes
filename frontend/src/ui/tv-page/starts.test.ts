// @vitest-environment happy-dom
import { playbackClock } from '../../../test/playback-clock'
// A start on the page of a TV (#4326), from the title that arrives to ten
// steady seconds of film, as the server gets it.
import { latestCode } from '@filmes/finder/playback-code'
import {
  noLocks,
  pageLocks,
  realLocks,
} from '../../../../packages/finder/page-locks.fixture'
import { tvProfile } from './diagnostics'
import { startOutcome, type StartReport } from '@filmes/finder/playback-start'
import type { TvReply } from '@filmes/finder/live'
import { receiver } from '@filmes/finder/receiver'
import { afterEach, beforeEach, expect, test, vi } from 'vite-plus/test'
import { BREAKS, PARTS, saidOfIt } from '../breaking-start.fixture'
import { film as watched } from '../film-props.fixture'
import { filmingVideo } from '../filming-video.fixture'
import { titleSources } from './converted-sources'
import { VideoPlayer } from './player'
import type { Answer, Casa } from './site'
import { Stage } from './stage'
import { tvStarts } from './starts'
import { receiverStarts } from './receiver-starts'
import { readMessages } from './words'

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
  realLocks()
  localStorage.clear()
  vi.useRealTimers()
  vi.restoreAllMocks()
})

type Body = Record<string, unknown>
const ok = (body: unknown): Answer => ({ status: 200, body })
const RESOLVER_MS = 1000

/** The TV with its own `<video>`, whose site takes a second to find a file. */
function tv(
  resolver?: (body: Body) => Answer,
  measured = true,
  casting = false,
  adapted = false,
) {
  const casa = {
    household: 'casa-do-bruno',
    name: 'Casa do Bruno',
    playback: true,
    profiles: [
      { person: 'bruno', name: 'Bruno', playbackProfile: watched.profile },
    ],
  } as unknown as Casa
  const told = new Map<string, StartReport>()
  const outcomes: Body[] = []
  const cuts: unknown[] = []
  const site = { down: false, throws: false }
  const answers: Record<string, (body: Body) => Answer | Promise<Answer>> = {
    posicao: ({ position = 0 }) => ok({ position, revisions: [1] }),
    transmitir: () => ok([]),
    legendas: () => ok({ subtitles: [] }),
    async resolver(body) {
      await new Promise((done) => setTimeout(done, RESOLVER_MS))
      const next = Number(body.from) + 1
      return (
        resolver?.(body) ?? ok({ url: `https://link.example/${next}`, next })
      )
    },
    desfecho: (body) => {
      if ('played' in body) outcomes.push(body)
      if (body.start && site.throws) throw new Error('https://secret.test')
      if (site.down) return { status: 503, body: null }
      if (body.cut) cuts.push(body)
      const start = body.start as StartReport | undefined
      if (start) told.set(start.id, start)
      return { status: 204, body: null }
    },
  }
  const asking = async (action: string, body: object) =>
    answers[action]?.(body as Body) ?? ok({})
  const screen = filmingVideo()
  screen.film.opens = true
  const machine = receiver(casa.household)
  const player = new VideoPlayer(screen.video, document.createElement('span'))
  let profile = ''
  const on = new Stage({
    openedProfile: (person) => {
      profile = tvProfile(casa.household, person)
    },
    ...(casting && { kind: 'chromecast' as const }),
    readMessages,
    receiver: machine,
    say: () => undefined,
    site: {
      casa: async () => casa,
      unlock: async () => 'opened',
      lock: async () => null,
      asking,
    },
    player,
    capabilities: async () => ({}),
    sources: (ask, body) => {
      const files = titleSources(ask, body, async () => () => undefined)
      if (!adapted) return files
      return {
        ...files,
        async next(...args: Parameters<typeof files.next>) {
          const file = await files.next(...args)
          if ('error' in file) return file
          return {
            ...file,
            adapted: true,
            film: {
              start: (video: HTMLVideoElement) => video.load(),
              stop: () => {},
              voices: {
                names: ['Original'],
                on: () => 0,
                language: () => 'en',
                hear: () => {},
              },
            },
          }
        },
      }
    },
    ...(measured && { starts: tvStarts(asking, () => profile) }),
    changed: () => undefined,
  })
  const hears = (frame: TvReply) => {
    const { act } = machine.receive(frame)
    if (act) on.act(act)
    return vi.advanceTimersByTimeAsync(0)
  }
  return {
    ...screen,
    on,
    player,
    told,
    cuts,
    outcomes,
    site,
    send: async (more: object = {}) => {
      const remotes = [{ id: 'bb', name: 'Celular', connected: true }]
      await hears({ type: 'opened', id: 'tv', remotes })
      await hears({
        type: 'title',
        film: 'tt1',
        chooser: 'bruno',
        controller: 'bb',
        ...more,
      })
    },
    /** What each start came to, in order. */
    starts: () =>
      [...told.values()].map(({ mode, sample, ...rest }) => {
        const events = 'events' in rest ? rest.events : []
        const trigger = events.find((e) => e.type === 'started')?.trigger
        return { mode, sample, trigger, ...startOutcome(events) }
      }),
  }
}

test('a silent frame callback leaves the advancing counter in charge', async () => {
  const { video, send, run, outcomes, starts, told } = tv()
  video.requestVideoFrameCallback = () => 1
  await send()
  await run(17_000)
  expect((await latestCode(tvProfile('casa-do-bruno', 'bruno')))?.code).toBe(
    [...told.keys()][0],
  )
  expect(outcomes).toMatchObject([{ played: true }])
  expect(starts()).toMatchObject([{ verdict: 'passed' }])
})

test('a clock and dimensions alone leave the start inconclusive', async () => {
  const { video, send, run, outcomes, starts } = tv()
  Object.assign(video, {
    requestVideoFrameCallback: undefined,
    getVideoPlaybackQuality: undefined,
  })
  await send()
  await run(17_000)
  expect(outcomes).toEqual([])
  expect(starts()).toMatchObject([
    { verdict: 'inconclusive', reason: 'unmeasured' },
  ])
})

test('a ready file without moving frames fails before the next one plays', async () => {
  const { send, run, film, outcomes } = tv()
  film.picture = false
  await send()
  await run(14_000)
  expect(outcomes).toEqual([])
  await run(2500)
  expect(outcomes).toMatchObject([
    { played: false, reason: 'media_first_frame' },
  ])
  film.picture = true
  await run(2000)
  expect(outcomes).toMatchObject([{ played: false }, { played: true }])
})

test('passes ten seconds after the picture moves with its sound', async () => {
  const { send, run, starts } = tv()
  await send()
  await run(13_000)
  expect(starts()).toMatchObject([
    {
      mode: 'tv-browser',
      sample: 'real',
      trigger: 'play',
      verdict: 'passed',
      retries: 0,
      stages: { list: 1000 },
    },
  ])
  expect(starts()[0]!.startMs).toBeGreaterThanOrEqual(1000)
  expect(starts()[0]!.startMs).toBeLessThan(1500)
})

test('its own way to where the phone stopped is no seek of hers', async () => {
  const { send, run, starts, video } = tv()
  await send({ position: 700_000 })
  await run(13_000)
  expect(video.currentTime).toBeGreaterThan(700)
  expect(starts()).toMatchObject([{ trigger: 'resume', verdict: 'passed' }])
})

test('counts the wait through a first copy that breaks', async () => {
  const { send, run, starts, player, film } = tv()
  await send()
  film.goes = film.picture = film.sound = false
  await run(3000)
  player.heard({ failed: 'media_stalled' })
  film.goes = film.picture = film.sound = true
  await run(13_000)
  expect(starts()).toMatchObject([{ verdict: 'passed', retries: 1 }])
  expect(starts()[0]!.startMs).toBeGreaterThanOrEqual(4000)
  expect(starts()[0]!.startMs).toBeLessThan(4500)
})

test('misses when the picture freezes while the time goes on', async () => {
  const { send, run, starts, film } = tv()
  await send()
  await run(5000)
  film.picture = false
  await run(3000)
  expect(starts()).toMatchObject([{ verdict: 'missed', reason: 'stalled' }])
})

test('a stall told while the site was down gets there later', async () => {
  const { send, run, starts, film, site } = tv()
  await send()
  await run(5000)
  site.down = true
  film.picture = false
  await run(5000)
  expect(starts()).toMatchObject([{ verdict: 'undecided' }])
  site.down = false
  await run(15_000)
  expect(starts()).toMatchObject([{ verdict: 'missed', reason: 'stalled' }])
})

test.each([
  ['no_source', 404, 'no-source'],
  ['playback_terms', 403, 'refused'],
  ['unavailable', 503, 'network'],
])('ends with %s as %s', async (error, status, reason) => {
  const { send, run, starts } = tv(() => ({ status, body: { error } }))
  await send()
  await run(2000)
  expect(starts()).toMatchObject([{ verdict: 'missed', reason }])
})

test('is a miss when she leaves the wait', async () => {
  const { send, on, starts } = tv()
  await send()
  on.key('back')
  await vi.advanceTimersByTimeAsync(0)
  expect(starts()).toMatchObject([{ verdict: 'missed', reason: 'cancelled' }])
})

test('tells her pause from a stop', async () => {
  const { send, run, on, starts } = tv()
  await send()
  await run(5000)
  on.key('pause')
  await run(3000)
  expect(starts()).toMatchObject([
    { verdict: 'inconclusive', reason: 'paused' },
  ])
})

test('her answer to a question before the film is the start', async () => {
  const asks = {
    message: 'Sem áudio em português.',
    languages: [{ language: 'en', label: 'Assistir em inglês' }],
  }
  const { send, run, on, starts } = tv((body) =>
    Number(body.from) === 0 && !accepted
      ? { status: 404, body: { error: 'no_source', asks } }
      : ok({ url: 'https://link.example/1', next: 1 }),
  )
  let accepted = false
  await send()
  await run(20_000)
  accepted = true
  on.act({ do: 'choose', value: 'Assistir em inglês' })
  await run(13_000)
  expect(starts()).toMatchObject([{ verdict: 'passed' }])
})

test('has no source with only cinema recordings left, and the one she picks is another start', async () => {
  const sourceDetails = [{ next: 1, camera: true, resolution: 1080 }]
  let picked = false
  const { send, run, on, starts } = tv(() =>
    picked
      ? ok({ url: 'https://link.example/1', next: 1, sourceDetails })
      : {
          status: 404,
          body: { error: 'no_source', cameraOnly: true, sourceDetails },
        },
  )
  await send()
  await run(2000)
  expect(starts()).toMatchObject([
    { trigger: 'play', verdict: 'missed', reason: 'no-source' },
  ])
  picked = true
  on.key('ok')
  await run(13_000)
  expect(starts()).toMatchObject([
    { verdict: 'missed' },
    { trigger: 'file-confirmed', verdict: 'passed' },
  ])
})

test.each([
  ['ended', 3000],
  ['ended', 14000],
  ['left', 14000],
] as const)('the stage records only %s after %i ms', async (terminal, ms) => {
  const { send, run, on, video, film, told } = tv()
  await send()
  await run(ms)
  if (terminal === 'ended') {
    film.paused = true
    video.dispatchEvent(new Event('ended'))
  } else on.key('stop')
  await run(1000)
  const entries = [...told.values()].at(-1)!.timeline!.entries
  expect(entries.at(-1)?.type).toBe(terminal)
  expect(entries.some((e) => e.type === 'conditions')).toBe(true)
  expect(
    entries.filter((e) => e.type === 'ended' || e.type === 'left'),
  ).toHaveLength(1)
})

const EPISODE = {
  film: 'tt2',
  episodeId: 'tt21',
  season: 1,
  episode: 1,
}
test.each([
  ['countdown-ended', false],
  ['wait-skipped', true],
])('says %s of the next episode', async (trigger, presses) => {
  const { send, run, on, video, film, starts, told } = tv(({ episode }) =>
    ok({
      url: `https://link.example/${String(episode)}`,
      next: 1,
      ...(episode === 1 && {
        nextEpisode: { episode: 'tt22', season: 1, number: 2, code: 'T1E2' },
      }),
    }),
  )
  await send(EPISODE)
  await run(12_500)
  film.paused = true
  video.dispatchEvent(new Event('ended'))
  await run(3000)
  if (presses) on.key('ok')
  await run(presses ? 13_000 : 20_000)
  const [first, second] = [...told.values()]
  expect(first?.timeline?.entries.at(-1)?.type).toBe('ended')
  expect(second?.timeline?.entries.some((e) => e.type === 'ended')).toBe(false)
  expect(starts()).toMatchObject([
    { trigger: 'play', verdict: 'passed' },
    { trigger, verdict: 'passed' },
  ])
})

test.each(PARTS)(
  'the film plays when the measuring breaks in %s',
  async (part) => {
    const { send, run, on, video, film, starts } = tv()
    BREAKS[part]!(video)
    await send()
    await run(13_000)
    expect(on.shown().view).toMatchObject({ at: 'playing' })
    expect(film.paused).toBe(false)
    expect(video.currentTime).toBeGreaterThan(10)
    on.key('back')
    await vi.advanceTimersByTimeAsync(0)
    const verdict = part === 'closing' ? 'passed' : 'inconclusive'
    expect(starts()).toMatchObject([{ verdict }])
    expect(saidOfIt().length).toBeLessThanOrEqual(1)
  },
)

test('the film plays when the telling throws', async () => {
  const { send, run, on, site } = tv()
  site.throws = true
  await send()
  await run(13_000)
  expect(on.shown().view).toMatchObject({ at: 'playing' })
})

test('a stage given nothing to measure with tells of no start', async () => {
  const { send, run, told, film } = tv(undefined, false)
  await send()
  await run(5000)
  expect(film.paused).toBe(false)
  expect(told.size).toBe(0)
})

test('a converted debrid file keeps its request route and reports the delivered conversion', async () => {
  const { send, run, told } = tv(
    () => ok({ url: 'https://link.example/1', next: 1, debridRef: 'fixture' }),
    true,
    false,
    true,
  )
  await send()
  await run(14000)
  const entries = [...told.values()].at(-1)?.timeline?.entries
  expect(
    entries?.filter((e) => e.type === 'requested' || e.type === 'effective'),
  ).toMatchObject([
    { type: 'requested', file: 1, route: 'debrid' },
    { type: 'effective', file: 1, route: 'conversion' },
  ])
})

test.each([true, false])(
  'a switch records the requested and playing files (rollback %s)',
  async (rollback) => {
    const sourceDetails = [
      { next: 1, resolution: 1080, codec: 'H.264' },
      { next: 2, resolution: 720, codec: 'H.264' },
    ]
    const { send, on, run, told, video, film } = tv(
      ({ from }) =>
        ok({
          url: 'https://link.example/' + String(from),
          next: Number(from) + 1,
          sourceDetails,
          debridRef: Number(from) ? undefined : 'fixture',
          converts: false,
        }),
      true,
      true,
    )
    await send()
    await run(14000)
    film.opens = !rollback
    on.act({ do: 'source', value: 2 })
    await run(2000)
    if (rollback) {
      film.opens = true
      video.dispatchEvent(new Event('error'))
      await run(2000)
    }
    // Replacing an already playing file need not toggle pause in the fixture.
    video.dispatchEvent(new Event('playing'))
    await run(4000)
    on.key('stop')
    await run(1000)
    const entries = [...told.values()].at(-1)?.timeline?.entries
    expect(
      entries?.filter((e) =>
        ['requested', 'effective', 'switch'].includes(e.type),
      ),
    ).toMatchObject([
      { type: 'requested', file: 1, route: 'debrid' },
      { type: 'effective', file: 1, route: 'debrid' },
      { type: 'requested', file: 2, route: 'link' },
      ...(rollback
        ? [
            { type: 'requested', file: 1, route: 'debrid' },
            { type: 'effective', file: 1, route: 'debrid' },
          ]
        : [{ type: 'switch' }, { type: 'effective', file: 2, route: 'link' }]),
    ])
  },
)

async function repeatedPrompt() {
  let pending = true
  const { send, on, run, told, starts } = tv(() =>
    pending
      ? {
          status: 409,
          body: { error: 'preparing', fileId: 'de', unknown: true },
        }
      : ok({ url: 'https://link.example/1', next: 1 }),
  )
  await send()
  await run(12000)
  on.act({ do: 'choose', value: 'Tentar novamente' })
  await run(12000)
  return {
    on,
    run,
    told,
    starts,
    ready: () => {
      pending = false
    },
  }
}

test('leaving a repeated preparation prompt cancels the same play', async () => {
  const { on, run, told, starts } = await repeatedPrompt()
  on.key('stop')
  await run(1000)
  expect(starts()).toMatchObject([
    { verdict: 'inconclusive', reason: 'unmeasured' },
  ])
  expect(
    [...told.values()][0]?.timeline?.entries.slice(-2).map((e) => e.type),
  ).toEqual(['cancelled', 'left'])
})
test('answering a repeated preparation prompt restarts only the clock', async () => {
  const { on, run, told, starts, ready } = await repeatedPrompt()
  ready()
  on.act({ do: 'choose', value: 'Tentar novamente' })
  await run(14000)
  on.key('stop')
  await run(1000)
  expect(starts()).toMatchObject([{ verdict: 'passed' }])
  expect(starts()[0]!.startMs).toBeLessThan(2000)
  const types = [...told.values()][0]?.timeline?.entries.map((e) => e.type)
  expect(
    types?.filter((t) => ['question', 'started', 'left'].includes(t)),
  ).toEqual(['started', 'question', 'started', 'question', 'started', 'left'])
})

const marks = () =>
  Object.keys(localStorage).filter((key) => key.endsWith('.open'))

test('a TV switched off in the middle of a film is told as the page opens again', async () => {
  const page = pageLocks()
  const off = page()
  off.open()
  const first = tv()
  await first.send()
  await first.run(13_000)
  const [id] = first.told.keys()
  expect(marks()).toHaveLength(1)
  off.dies()
  page().open()
  const next = tv()
  await vi.advanceTimersByTimeAsync(0)
  expect(next.cuts).toEqual([{ cut: { id } }])
  expect(marks()).toEqual([])
})

test('a film on in another tab of the TV, and one she stopped, are not told', async () => {
  const page = pageLocks()
  page().open()
  const first = tv()
  await first.send()
  await first.run(13_000)
  page().open()
  const next = tv()
  await vi.advanceTimersByTimeAsync(0)
  expect(marks()).toHaveLength(1)
  first.on.key('stop')
  await first.run(1000)
  expect(marks()).toEqual([])
  tv()
  await vi.advanceTimersByTimeAsync(0)
  expect([...first.cuts, ...next.cuts]).toEqual([])
})

test('the browser of an old TV, with no Web Locks, plays and reports as before', async () => {
  noLocks()
  const { send, run, starts } = tv()
  await send()
  await run(13_000)
  expect(starts()).toMatchObject([{ verdict: 'passed' }])
  expect(marks()).toEqual([])
})

test('the Cast receiver measures playback on its own clock', async () => {
  const reports: StartReport[] = []
  const starts = receiverStarts(
    { id: 'test', message: { sent: 50, received: 100 } },
    (report) => {
      reports.push(report)
    },
  )
  const { video, run } = filmingVideo()
  starts.begin({ trigger: 'play' })
  starts.watch(video)
  await video.play()
  await run(3000)
  starts.left()
  const last = reports.at(-1)!
  expect(last).toMatchObject({ mode: 'cast', from: 'receiver' })
  expect(
    last.timeline?.entries.filter((e) => e.type === 'conditions'),
  ).toMatchObject([
    { at: 1000, audioAdvancing: null },
    { at: 2000, audioAdvancing: true },
    { at: 3000, videoAdvancing: true },
  ])
})
