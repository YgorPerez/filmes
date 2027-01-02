// @vitest-environment happy-dom
import { playbackClock } from '../../test/playback-clock'
// A start in the site's own player, from her tap to ten steady seconds of film
// (#4326), as the server gets it.
import { playingNow, receiveFailures } from '@filmes/finder/failure-report'
import { startOutcome, type StartReport } from '@filmes/finder/playback-start'
import { forgetFiles } from '@filmes/finder/forget-links'
import { startsOf } from '@filmes/finder/pending-starts'
import {
  pageLocks,
  realLocks,
} from '../../../packages/finder/page-locks.fixture'
import { latestCode } from '@filmes/finder/playback-code'
import { noteStart } from '@filmes/finder/start-intent'
import {
  useCountdown,
  usePlayer,
  type FilmPlayerProps,
} from '@filmes/finder/web-player'
import { DetailsBody } from './player-details'
import { act, cleanup, render, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vite-plus/test'
import { BREAKS, PARTS, saidOfIt } from './breaking-start.fixture'
import { film } from './film-props.fixture'
import { filmingVideo, type Says } from './filming-video.fixture'

const file = (next: number, id: string) => ({
  next,
  fileId: id.repeat(64),
  audio: ['pt-BR'],
})
const FILES = [file(1, 'a'), file(2, 'b')]

type Body = Record<string, unknown>
let told: Map<string, StartReport>
let resolverMs: number
/** Where she stopped, in milliseconds. */
let place: number
let resolver: (body: Body) => Response

beforeEach(() => {
  playbackClock()
  localStorage.clear()
  sessionStorage.clear()
  told = new Map()
  resolverMs = 1000
  place = 0
  resolver = ({ failedFiles = [] }) => {
    const left = FILES.find(
      (f) => !(failedFiles as string[]).includes(f.fileId),
    )
    return left
      ? Response.json({
          ...left,
          url: `https://link.example/${left.next}`,
          sources: [1, 2],
          sourceDetails: FILES,
          remaining: 2 - left.next,
        })
      : Response.json({ error: 'no_source' }, { status: 404 })
  }
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    const body = JSON.parse((init?.body as string) ?? '{}') as Body
    if (url.endsWith('desfecho')) {
      const start = body.start as StartReport | undefined
      if (start) told.set(start.id, start)
      return new Response(null, { status: 204 })
    }
    if (!url.endsWith('resolver'))
      return Response.json({ position: place, revisions: [1] })
    await new Promise((done) => setTimeout(done, resolverMs))
    return resolver(body)
  })
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  driven(false)
})
afterEach(() => {
  cleanup()
  Reflect.deleteProperty(navigator, 'webdriver')
  Reflect.deleteProperty(document, 'hidden')
  realLocks()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

/** Whether a test drives this browser. */
const driven = (value: boolean) =>
  Object.defineProperty(navigator, 'webdriver', { value, configurable: true })
const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms))

function open(props: FilmPlayerProps = film, says?: Says) {
  const { result, unmount } = renderHook(() => usePlayer(props, () => {}))
  const screen = filmingVideo(says)
  let detach: (() => void) | undefined
  return {
    ...screen,
    player: () => result.current,
    /** She taps Play, and the film's file arrives. */
    play: async () => {
      await act(async () => void result.current.play(0))
      await pass(resolverMs)
    },
    /** The page shows the file, and it plays. */
    show: async () => {
      await act(async () => {
        detach?.()
        detach = result.current.attach(screen.video) as () => void
        result.current.loaded(screen.video)
        await screen.video.play()
      })
    },
    run: (ms: number) => act(() => screen.run(ms)),
    leave: async () => {
      await act(async () => {
        detach?.()
        unmount()
      })
    },
  }
}

/** The starts the server got, in order, by what each came to. */
const starts = () =>
  [...told.values()].map((start) => {
    if (start.mode === 'cast') throw new Error('not a Cast')
    const { stages, ...outcome } = startOutcome(start.events)
    const trigger = start.events.find((e) => e.type === 'started')?.trigger
    return {
      mode: start.mode,
      sample: start.sample,
      trigger,
      stages,
      ...outcome,
    }
  })

function stallPosition(stage: 'headers' | 'body') {
  const answer = fetch
  const late = Promise.withResolvers<Response>()
  const reads: RequestInit[] = []
  const writes: Body[] = []
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    if (url.endsWith('posicao')) {
      const body = JSON.parse(init.body as string) as Body
      if ('position' in body) writes.push(body)
      else if (reads.push(init) === 1) {
        if (stage === 'headers') return late.promise
        const response = Response.json({})
        response.json = async () => (await late.promise).json()
        return response
      }
    }
    return answer(url, init)
  })
  function release() {
    late.resolve(Response.json({ position: 9000, revisions: [7] }))
  }
  return { reads, writes, release }
}

it.each(['headers', 'body'] as const)(
  'offers a fresh read after a stall reading position %s before mounting',
  async (stage) => {
    const { reads, writes, release } = stallPosition(stage)
    const { play, player, show, video, run, leave } = open()
    await play()
    expect(reads).toHaveLength(1)
    expect(player().source).toBeUndefined()
    await pass(10_000)
    expect(player().failure?.position).toBe(true)
    expect(reads[0]?.signal?.aborted).toBe(true)
    expect(writes).toHaveLength(0)
    place = 620_000
    await act(() => player().settle(false))
    expect(reads).toHaveLength(2)
    expect(player().source?.url).toBe('https://link.example/1')
    await act(async () => release())
    await show()
    expect(video.currentTime).toBe(620)
    await run(15_000)
    await leave()
    expect(writes[0]?.revisions).toEqual([1])
  },
)

it('starts over only by choice and never saves over the late position', async () => {
  const { writes, release } = stallPosition('body')
  const { play, player, show, video, run, leave } = open()
  await play()
  await pass(10_000)
  expect(playingNow()?.[0].steps).toContainEqual(
    expect.objectContaining({ step: 'progress', reason: 'network_timeout' }),
  )
  await act(() => player().settle(true))
  await act(async () => release())
  await show()
  expect(video.currentTime).toBe(0)
  await run(15_000)
  await leave()
  expect(writes).toHaveLength(0)
})

it('discards the pending position when she closes the player', async () => {
  const { reads, release } = stallPosition('body')
  const { play, player } = open()
  await play()
  act(() => player().stopRecovery(false))
  expect(reads[0]?.signal?.aborted).toBe(true)
  await act(async () => release())
  await pass(10_000)
  expect(player().failure).toBeUndefined()
  expect(player().source).toBeUndefined()
})

it('ends playback when the position retry reports revoked access', async () => {
  stallPosition('headers')
  const { play, player } = open()
  await play()
  await pass(10_000)
  vi.stubGlobal('fetch', async () =>
    Response.json({ error: 'left' }, { status: 401 }),
  )
  await act(() => player().settle(false))
  expect(player().failure?.refused).toBe(true)
  expect(player().source).toBeUndefined()
})

it.each(['household', 'episode'])(
  'aborts the old position when the %s changes',
  async (change) => {
    const { reads, release } = stallPosition('body')
    const { result, rerender } = renderHook(
      (props: FilmPlayerProps) => usePlayer(props, () => {}),
      { initialProps: film },
    )
    await act(async () => void result.current.play(0))
    await pass(resolverMs)
    rerender({
      ...film,
      ...(change === 'household'
        ? { household: 'other' }
        : {
            episode: {
              episodeId: 'tt9050712',
              season: 1,
              episode: 2,
              code: 'T1E2',
            },
          }),
    })
    expect(reads[0]?.signal?.aborted).toBe(true)
    await act(async () => release())
    await act(async () => void result.current.play(0))
    await pass(resolverMs)
    expect(reads).toHaveLength(2)
    expect(result.current.source?.url).toBe('https://link.example/1')
  },
)

it('passes ten seconds after the picture moves with its sound', async () => {
  const { play, show, run } = open()
  await play()
  await show()
  await run(9000)
  expect(starts()).toMatchObject([{ verdict: 'undecided', trigger: 'play' }])
  await run(2000)
  expect(starts()).toMatchObject([
    { mode: 'computer', sample: 'real', verdict: 'passed', retries: 0 },
  ])
  expect(
    [...told.values()][0]?.timeline?.entries.some(
      (e) => e.type === 'conditions',
    ),
  ).toBe(true)
  const [{ startMs, stages }] = starts() as [ReturnType<typeof starts>[0]]
  expect(startMs).toBeGreaterThanOrEqual(1000)
  expect(startMs).toBeLessThan(1500)
  expect(stages.list).toBe(1000)
})

it('keeps a test run out of the real ones', async () => {
  driven(true)
  const { play } = open()
  await play()
  expect(starts()).toMatchObject([{ sample: 'controlled' }])
})

const LG =
  'Mozilla/5.0 (Web0S; Linux/SmartTV) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/108.0.0.0 Safari/537.36'
it.each([
  ['phone', 'a phone', true, 390, 844, undefined],
  ['phone', 'a tablet', true, 820, 1180, undefined],
  ['computer', 'a computer', false, 1920, 1080, undefined],
  ['tv-browser', 'the browser of a TV', false, 1920, 1080, LG],
])('counts as %s on %s', async (mode, _, touch, width, height, agent) => {
  vi.stubGlobal('matchMedia', () => ({
    matches: touch,
    addEventListener() {},
    removeEventListener() {},
  }))
  vi.stubGlobal('screen', { width, height })
  if (agent) vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(agent)
  const { play } = open()
  await play()
  expect(starts()).toMatchObject([{ mode }])
})

it('is no start while the browser only says that it can play', async () => {
  const { play, show, film: shown, video, run } = open()
  await play()
  shown.picture = shown.sound = shown.goes = false
  await show()
  video.dispatchEvent(new Event('canplay'))
  await run(5000)
  expect(starts()).toMatchObject([{ verdict: 'undecided', waiting: true }])
  await run(3000)
  expect(starts()).toMatchObject([
    { verdict: 'missed', reason: 'slow', waiting: true },
  ])
})

it('counts the wait through a first copy that fails', async () => {
  const { play, show, player, film: shown, run } = open()
  await play()
  const before = playingNow()?.[0].playbackStart
  shown.picture = shown.sound = shown.goes = false
  await show()
  await run(1000)
  await act(async () => void player().play(1, true))
  await pass(1000)
  expect(player().source?.url).toBe('https://link.example/2')
  expect(playingNow()?.[0].playbackStart?.id).toBe(before?.id)
  shown.picture = shown.sound = shown.goes = true
  await show()
  await run(11_000)
  expect(starts()).toMatchObject([{ verdict: 'passed', retries: 1 }])
  expect(playingNow()?.[0].playbackStart).toMatchObject({
    id: before?.id,
    retries: 1,
    movingAudioMs: starts()[0]?.startMs,
  })
  expect(starts()[0]!.startMs).toBeGreaterThanOrEqual(3000)
  expect(starts()[0]!.startMs).toBeLessThan(3500)
})

it('waits for the sound that comes after the picture', async () => {
  const { play, show, film: shown, run } = open()
  await play()
  // This browser counted sound before: a zero is silence.
  await show()
  await run(100)
  expect(starts()[0]!.startMs).toBeLessThan(1500)
  cleanup()
  told.clear()
  const late = open()
  await late.play()
  late.film.sound = false
  await late.show()
  await late.run(3000)
  late.film.sound = true
  await late.run(11_000)
  expect(shown.sound).toBe(true)
  expect(starts()[0]!.startMs).toBeGreaterThanOrEqual(4000)
  expect(starts()[0]!.startMs).toBeLessThan(4500)
})

it('misses when the picture freezes while the time goes on', async () => {
  const { play, show, film: shown, run } = open()
  await play()
  await show()
  await run(4000)
  const playbackStart = playingNow()?.[0].playbackStart
  expect(playbackStart?.delivery).toMatchObject([
    { attempt: 1, firstMotionMs: expect.any(Number) },
  ])
  expect(playbackStart?.movingAudio).toBe('observed')
  expect(playbackStart?.audible).toBe('unavailable')
  expect(playbackStart?.movingAudioMs).toBe(starts()[0]?.startMs)
  expect(playbackStart?.id).toBeTruthy()
  expect([...told.keys()]).not.toContain(playbackStart?.id)
  shown.picture = false
  await run(3000)
  expect(playingNow()?.[0].playbackStart).toMatchObject({
    id: playbackStart?.id,
    stall: 'stalled',
  })
  expect(starts()).toMatchObject([{ verdict: 'missed', reason: 'stalled' }])
})

it('misses when the film stops for data', async () => {
  const { play, show, film: shown, run } = open()
  await play()
  await show()
  await run(4000)
  shown.picture = shown.sound = shown.goes = false
  await run(1500)
  expect(starts()).toMatchObject([{ verdict: 'missed', reason: 'stalled' }])
})

it('counts a film she muted as heard', async () => {
  const { play, show, video, run } = open()
  await play()
  video.muted = true
  await show()
  await run(11_000)
  expect(starts()).toMatchObject([{ verdict: 'passed' }])
})

it.each([
  ['pause', 'paused'],
  ['seek', 'sought'],
])('tells her %s from a stop', async (what, reason) => {
  const { play, show, video, run } = open()
  await play()
  await show()
  await run(4000)
  await act(async () => {
    if (what === 'pause') video.pause()
    else video.currentTime = 900
  })
  await run(3000)
  expect(starts()).toMatchObject([{ verdict: 'inconclusive', reason }])
})

it('does not take its own way to where she stopped for a seek of hers', async () => {
  place = 620_000
  const { play, show, video, run } = open({ ...film, position: 620_000 })
  await play()
  await show()
  expect(video.currentTime).toBe(620)
  await run(11_000)
  expect(starts()).toMatchObject([{ trigger: 'resume', verdict: 'passed' }])
})

it.each<[string, Says, string, string | undefined]>([
  ['no count of the sound', { bytes: false }, 'inconclusive', 'unmeasured'],
  ['no sound track', { bytes: false, mozHasAudio: false }, 'passed', undefined],
  ['only a count of the frames', { frames: 'count' }, 'passed', undefined],
])('with %s it is %s', async (_, says, verdict, reason) => {
  const { play, show, run } = open(film, says)
  await play()
  await show()
  await run(11_000)
  expect(starts()).toMatchObject([{ verdict }])
  expect(starts()[0]!.reason).toBe(reason)
  const evidence = playingNow()?.[0].playbackStart
  expect(evidence?.movingAudio).toBe(
    says.bytes === false ? 'unavailable' : 'observed',
  )
  expect(evidence?.movingAudioMs).toBe(
    says.bytes === false ? undefined : starts()[0]?.startMs,
  )
})

it('says nothing of a film whose frames the browser does not tell', async () => {
  const { play, show, run, leave } = open(film, { frames: 'none' })
  await play()
  await show()
  await run(20_000)
  await leave()
  expect(starts()).toMatchObject([
    { verdict: 'inconclusive', reason: 'unmeasured' },
  ])
})

it('does not judge a film in a hidden page', async () => {
  const { play, show, run } = open()
  await play()
  await show()
  await run(4000)
  Object.defineProperty(document, 'hidden', { value: true, configurable: true })
  document.dispatchEvent(new Event('visibilitychange'))
  await run(3000)
  expect(starts()).toMatchObject([
    { verdict: 'inconclusive', reason: 'unmeasured' },
  ])
})

it('reports a cancelled slow wait once without linking the anonymous start', async () => {
  const reports: object[] = []
  const stop = receiveFailures({
    leaves: async () => true,
    send: (failure) => void reports.push(failure),
  })
  try {
    const { play, leave } = open()
    await play()
    const id = playingNow()?.[0].playbackStart?.id
    await pass(8500)
    await leave()
    expect(reports).toMatchObject([
      { code: 'slow_start', playbackStart: { id, cancelled: true } },
    ])
    expect(starts()).toMatchObject([
      { verdict: 'missed', reason: 'slow', cancelled: true },
    ])
    expect(id).toBeTruthy()
    expect(JSON.stringify([...told.values()])).not.toContain(id)
  } finally {
    stop()
  }
})

it('is a miss when she gives up the wait', async () => {
  const { play, leave } = open()
  await play()
  await leave()
  expect(starts()).toMatchObject([
    { verdict: 'missed', reason: 'cancelled', cancelled: true },
  ])
})

it.each([
  ['no_source', 404, 'no-source'],
  ['playback_terms', 403, 'refused'],
  ['provider_denied', 403, 'refused'],
  ['provider_unavailable', 503, 'network'],
])('ends with %s as %s', async (error, status, reason) => {
  resolver = () => Response.json({ error }, { status })
  const { play } = open()
  await play()
  await pass(1000)
  expect(starts()).toMatchObject([{ verdict: 'missed', reason }])
})

it('opens again what failed there', async () => {
  const answers = resolver
  resolver = () => Response.json({ error: 'unavailable' }, { status: 503 })
  const { play, show, run } = open()
  await play()
  await pass(1000)
  resolver = answers
  await play()
  await show()
  await run(11_000)
  expect(starts()).toMatchObject([
    { trigger: 'play', verdict: 'missed' },
    { trigger: 'reopen', verdict: 'passed' },
  ])
})

it('fails for the last file once no other is left', async () => {
  const { play, player } = open()
  await play()
  for (const next of [1, 2]) {
    await act(async () => void player().play(next, true))
    await pass(1000)
  }
  expect(starts()).toMatchObject([
    { verdict: 'missed', reason: 'media', retries: 2 },
  ])
})

it('has no source with only cinema recordings left, and the one she picks is another start', async () => {
  const sourceDetails = [{ ...FILES[0]!, camera: true }]
  resolver = ({ from }) =>
    from === 0 && !picked
      ? Response.json(
          { error: 'no_source', cameraOnly: true, sources: [1], sourceDetails },
          { status: 404 },
        )
      : Response.json({
          ...sourceDetails[0]!,
          url: 'https://link.example/1',
          sources: [1],
          sourceDetails,
        })
  let picked = false
  const { play, show, run, player } = open()
  await play()
  await pass(1000)
  expect(player().failure?.recordings).toHaveLength(1)
  picked = true
  await act(async () => void player().chooseSource(1))
  await pass(1000)
  await show()
  await run(11_000)
  expect(starts()).toMatchObject([
    { trigger: 'play', verdict: 'missed', reason: 'no-source' },
    { trigger: 'file-confirmed', verdict: 'passed' },
  ])
})

it('is no failure that an episode has not aired', async () => {
  resolver = () =>
    Response.json(
      { error: 'no_source', notAired: { message: 'Ainda não estreou' } },
      { status: 404 },
    )
  const { play } = open()
  await play()
  await pass(1000)
  expect(starts()).toMatchObject([
    { verdict: 'inconclusive', reason: 'unmeasured' },
  ])
})

it('starts again when she tries after a terminal error', async () => {
  resolver = () => Response.json({ error: 'no_source' }, { status: 404 })
  const { play } = open()
  await play()
  await pass(1000)
  const previous = playingNow()?.[0].playbackStart?.id
  expect(previous).toBeTruthy()
  await play()
  await pass(1000)
  expect(playingNow()?.[0].playbackStart?.id).not.toBe(previous)
  const steps = playingNow()?.[0].steps
  expect(steps?.filter((step) => step.status === 404)).toHaveLength(1)
  expect(starts()).toMatchObject([
    { verdict: 'missed', reason: 'no-source' },
    { verdict: 'missed', reason: 'no-source' },
  ])
})

it('counts the load of the page that her tap opened', async () => {
  vi.resetModules()
  const { followPlayTaps } = await import('./play-now')
  const stop = followPlayTaps()
  document.body.innerHTML = `<a href="${location.pathname}#continuar">Continuar</a>`
  const link = document.querySelector('a')!
  link.addEventListener('click', (event) => event.preventDefault())
  link.click()
  stop()
  await pass(2000)
  // The page it opens has none of this one's memory.
  vi.resetModules()
  const opened = await import('@filmes/finder/web-player')
  const { result } = renderHook(() =>
    opened.usePlayer({ ...film, resumeNow: true }, () => {}),
  )
  await pass(1000)
  const { video, run } = filmingVideo()
  await act(async () => {
    result.current.attach(video)
    result.current.loaded(video)
    await video.play()
  })
  await act(() => run(11_000))
  expect(starts()).toMatchObject([{ verdict: 'passed' }])
  expect(starts()[0]!.startMs).toBeGreaterThanOrEqual(3000)
  expect(starts()[0]!.startMs).toBeLessThan(3500)
  expect(starts()[0]!.stages.player).toBeGreaterThanOrEqual(2000)
})

it('asks for no frame of a film that is not playing, which would open it otherwise', async () => {
  const { play, player, video, run } = open()
  const frames = vi.spyOn(video, 'requestVideoFrameCallback')
  await play()
  await act(async () => void player().attach(video))
  await run(1000)
  expect(frames).not.toHaveBeenCalled()
  await act(() => video.play())
  await run(100)
  expect(frames).toHaveBeenCalled()
})

it('does not guess when she asked for a film that opens by its address', async () => {
  open({ ...film, resumeNow: true })
  await pass(2000)
  expect(starts()).toMatchObject([
    { verdict: 'inconclusive', reason: 'unmeasured' },
  ])
})

const episode = {
  ...film,
  episode: { episodeId: 'tt9000202', season: 1, episode: 2 },
} as FilmPlayerProps

it('counts the tap on an episode whose player was not there', async () => {
  noteStart({ episode: 'tt9000202' })
  await pass(500)
  const { show, run } = open(episode)
  await pass(1000)
  await show()
  await run(11_000)
  expect(starts()).toMatchObject([{ trigger: 'play', verdict: 'passed' }])
  expect(starts()[0]!.startMs).toBeGreaterThanOrEqual(1500)
})

it.each([
  ['countdown-ended', false],
  ['wait-skipped', true],
])('says %s of the next episode', async (trigger, taps) => {
  const next = {
    title: 'Dois',
    episode: 'tt9000202',
    season: 1,
    number: 2,
    code: 'T1E2',
  }
  const { result, unmount } = renderHook(() =>
    useCountdown(next, true, { ...film, advance: () => {} }),
  )
  await pass(3000)
  if (taps) act(() => result.current.start())
  else await pass(7000)
  unmount()
  const { show, run } = open(episode)
  await pass(1000)
  await show()
  await run(11_000)
  expect(starts()).toMatchObject([{ trigger, verdict: 'passed' }])
})

it('records her own file apart', async () => {
  const { player, show, run } = open()
  await act(async () => player().supply('blob:http://localhost/casa'))
  await show()
  await run(11_000)
  expect(starts()).toMatchObject([
    { trigger: 'file-confirmed', sample: 'own-copy', verdict: 'passed' },
  ])
})

it('says so when she picks a file by hand', async () => {
  const { player } = open()
  await act(async () => void player().play(1, false, undefined, true))
  await pass(1000)
  expect(starts()).toMatchObject([{ trigger: 'file-confirmed' }])
})

it('is one start through another mount of the video', async () => {
  const { play, show, run } = open()
  await play()
  await show()
  await run(3000)
  await show()
  await run(9000)
  expect(starts()).toMatchObject([{ verdict: 'passed', retries: 0 }])
})

it.each(PARTS)(
  'the film plays when the measuring breaks in %s, and no start is judged by it',
  async (part) => {
    const { play, show, run, video, film: shown, player, leave } = open()
    BREAKS[part]!(video)
    await play()
    await show()
    await run(12_000)
    expect(player().source?.url).toBe('https://link.example/1')
    expect(player().failure).toBeUndefined()
    expect(shown.paused).toBe(false)
    expect(video.currentTime).toBeGreaterThan(10)
    await leave()
    // One that broke once it was judged stays as it was.
    const verdict = part === 'closing' ? 'passed' : 'inconclusive'
    expect(starts()).toMatchObject([{ verdict }])
    expect(saidOfIt().length).toBeLessThanOrEqual(1)
    expect(JSON.stringify(saidOfIt())).not.toContain('secret')
  },
)

it('the film plays when nothing can be sent of its start', async () => {
  const site = globalThis.fetch
  vi.stubGlobal('fetch', (url: string, init?: RequestInit) => {
    if (url.endsWith('desfecho')) throw new Error('https://secret.test')
    return site(url, init)
  })
  const { play, show, run, film: shown, player } = open()
  await play()
  await show()
  await run(12_000)
  expect(player().failure).toBeUndefined()
  expect(shown.paused).toBe(false)
})

it('keeps a client wait with its failed file across recovery', async () => {
  const { play, show, player, video } = open()
  await play()
  await show()
  video.dispatchEvent(new Event('waiting'))
  await pass(900)
  video.dispatchEvent(new Event('waiting'))
  await pass(300)
  video.dispatchEvent(new Event('playing'))
  await act(async () => void player().play(1, true))
  await pass(1000)
  expect(playingNow()?.[0].playbackStart?.delivery).toEqual([
    { attempt: 1, bufferingMs: 1200, delay: 'buffering' },
    { attempt: 2, preparationMs: 1000, delay: 'preparation' },
  ])
})

it.each([
  [1300, 40, 'upstream'],
  [10, 800, 'proxy'],
  [500, 600, 'overlap'],
] as const)(
  'reports only the proxy range of this attempt (%i, %i)',
  async (upstream, proxy, delay) => {
    const path = '/api/video/PRIVATE'
    resolver = () =>
      Response.json({
        ...FILES[0],
        url: 'https://private.example/film',
        proxy: path,
        sources: [1, 2],
        sourceDetails: FILES,
        remaining: 1,
      })
    const { play, show, player, video } = open()
    await play()
    await show()
    expect(playingNow()?.[0].file?.id).toBe(FILES[0]!.fileId)
    const range = {
      startTime: performance.now(),
      responseStart: performance.now() + upstream + proxy,
      serverTiming: [
        { name: 'finder-upstream', duration: upstream, description: 'PRIVATE' },
        { name: 'finder-proxy', duration: proxy },
      ],
    }
    const stale = {
      startTime: -1000,
      responseStart: -50,
      serverTiming: [
        { name: 'finder-upstream', duration: 900 },
        { name: 'finder-proxy', duration: 50 },
      ],
    }
    vi.spyOn(performance, 'getEntriesByName').mockImplementation((name) =>
      name === new URL(path, location.href).href
        ? ([
            stale,
            range,
            { ...range, responseStart: undefined },
          ] as unknown as PerformanceEntry[])
        : [],
    )
    const together = delay === 'overlap'
    if (together) {
      await act(async () => player().fileStart().converting?.(true))
      video.dispatchEvent(new Event('waiting'))
    }
    await pass(2000)
    expect(playingNow()?.[0].playbackStart?.delivery).toEqual([
      {
        attempt: 1,
        delay,
        upstreamMs: upstream,
        proxyMs: proxy,
        ...(together && { conversionMs: 2000, bufferingMs: 2000 }),
      },
    ])
  },
)

it('keeps metadata separate and times conversion until the reader finishes', async () => {
  const { play, show, player, video } = open()
  await play()
  await show()
  video.dispatchEvent(new Event('loadedmetadata'))
  expect(playingNow()?.[0].playbackStart?.delivery).toEqual([
    { attempt: 1, delay: 'unknown' },
  ])
  await act(async () => player().fileStart().converting?.(true))
  await pass(700)
  await act(async () => player().fileStart().converting?.(false))
  await pass(300)
  expect(playingNow()?.[0].playbackStart?.delivery).toEqual([
    { attempt: 1, delay: 'conversion', conversionMs: 700 },
  ])
})

it('explains uncertain audio once in optional details of a playing file', async () => {
  const answer = resolver
  resolver = (body) => {
    const response = answer(body)
    response.headers.set(
      'Finder-Discovery',
      JSON.stringify({
        uncertain: 1,
        providers: [
          { evaluation: { missedInspection: 2, wrongLanguage: 'private' } },
          { evaluation: { missedInspection: 1, cap: 3 } },
        ],
      }),
    )
    return response
  }
  const { play, show, player } = open()
  await play()
  await show()
  const panel = render(
    <DetailsBody
      playing={{ detail: { next: 1 } }}
      reasons={player().searchReasons()}
    />,
  )
  const details = panel.getByText('Detalhes da busca').closest('details')!
  expect(details.open).toBe(false)
  expect(panel.getAllByText('Idioma do áudio incerto')).toHaveLength(1)
  expect(details.textContent).toContain('Resolução fora do filtro')
  expect(details.textContent).not.toContain('Sem o áudio pedido')
})

it('takes only debrid opening time from the first combined discovery request', async () => {
  const answer = resolver
  resolver = (body) => {
    const response = answer(body)
    response.headers.set(
      'Finder-Discovery',
      JSON.stringify({
        listMs: 350,
        resolveMs: 980,
        openMs: 510,
        host: 'private.example',
        // One row a provider, as the server sends them (#5921).
        providers: Array.from({ length: 12 }, (_, slot) => ({
          slot,
          state: 'answered',
          cached: true,
          limit: 'unknown',
          listed: 194,
          matched: 193,
          admitted: 193,
          eligible: 165,
          selected: 0,
        })),
      }),
    )
    return response
  }
  const { play } = open()
  await play()
  expect(playingNow()?.[0].playbackStart?.delivery).toEqual([
    { attempt: 1, delay: 'preparation', preparationMs: 510 },
  ])
})

it('keeps waits separate when recovery follows the steady start window', async () => {
  const { play, show, run, video, player } = open()
  await play()
  await show()
  await run(11_000)
  video.dispatchEvent(new Event('waiting'))
  await pass(500)
  video.dispatchEvent(new Event('playing'))
  await act(async () => void player().play(1, true))
  await pass(1000)
  expect(player().source?.url).toBe('https://link.example/2')
  expect(playingNow()?.[0].playbackStart?.delivery).toEqual([
    {
      attempt: 1,
      firstMotionMs: expect.any(Number),
      bufferingMs: 500,
      delay: 'buffering',
    },
    { attempt: 2, delay: 'unknown' },
  ])
})

it('attributes waits on a retained video to the retry and detaches safely', async () => {
  const { playbackTrace } =
    await import('../../../packages/finder/playback-trace')
  const trace = playbackTrace()
  const video = document.createElement('video')
  Object.defineProperty(video, 'paused', { configurable: true, value: false })
  const stop = trace.watchDelivery(video)
  trace.retry()
  video.dispatchEvent(new Event('waiting'))
  await pass(400)
  video.dispatchEvent(new Event('playing'))
  stop()
  expect(trace.playbackStart()?.delivery).toEqual([
    { attempt: 1, delay: 'unknown' },
    { attempt: 2, delay: 'buffering', bufferingMs: 400 },
  ])
  const detach = trace.watchDelivery(video)
  Object.defineProperty(video, 'paused', {
    get() {
      throw new Error()
    },
  })
  expect(() => video.dispatchEvent(new Event('waiting'))).not.toThrow()
  vi.spyOn(video, 'removeEventListener').mockImplementation(() => {
    throw new Error()
  })
  expect(detach).not.toThrow()
  vi.spyOn(video, 'addEventListener').mockImplementation(() => {
    throw new Error()
  })
  expect(() => trace.watchDelivery(video)()).not.toThrow()
})

it.each([false, true])(
  'supplying a local file after a prompt keeps one play (controlled %s)',
  async (controlled) => {
    driven(controlled)
    resolver = () =>
      Response.json(
        { error: 'no_source', notAired: { message: 'Ainda não estreou' } },
        { status: 404 },
      )
    const { play, player, show, run, leave } = open()
    await play()
    await pass(1000)
    const [id] = told.keys()
    expect(starts()).toMatchObject([
      { sample: controlled ? 'controlled' : 'real', reason: 'unmeasured' },
    ])
    await act(async () => player().supply('blob:http://localhost/casa'))
    await show()
    await run(11000)
    await leave()
    expect([...told.keys()]).toEqual([id])
    expect((await latestCode(film.person))?.code).toBe(id)
    expect(starts()).toMatchObject([
      { sample: controlled ? 'controlled' : 'own-copy', verdict: 'passed' },
    ])
  },
)

const marks = () =>
  Object.keys(localStorage).filter((key) => key.endsWith('.open'))

it.each(['she leaves', 'the page goes to the Back cache', 'the film ends'])(
  'a play is marked as open, also paused, until %s',
  async (how) => {
    document.documentElement.dataset.access = 'conta-1'
    startsOf(film.person, localStorage, false)
    pageLocks()().open()
    const { play, show, run, leave, video } = open()
    await play()
    await show()
    const [id] = told.keys()
    expect(marks()).toEqual([expect.stringContaining(id!)])
    await run(12_000)
    await act(async () => video.pause())
    await pass(120_000)
    expect(marks()).toHaveLength(1)
    if (how === 'she leaves') await leave()
    else if (how === 'the film ends')
      await act(async () => void video.dispatchEvent(new Event('ended')))
    else await act(async () => void window.dispatchEvent(new Event('pagehide')))
    expect(marks()).toEqual([])
    const entries = told.get(id!)?.timeline?.entries
    expect(['left', 'ended']).toContain(entries?.at(-1)?.type)
  },
)

it('a paused film goes on reporting, well within what the server waits', async () => {
  const { play, show, run, video } = open()
  await play()
  await show()
  await run(70_000)
  await act(async () => video.pause())
  await pass(20_000)
  const last = () => [...told.values()][0]?.timeline?.entries.at(-1)?.order ?? 0
  // The server calls it silent after five minutes.
  for (let i = 0; i < 5; i++) {
    const before = last()
    await pass(120_000)
    expect(last()).toBeGreaterThan(before)
  }
})

it('a player already open at sign-out cannot store a later play', async () => {
  const old = open()
  await forgetFiles(localStorage)
  await old.play()
  await old.leave()
  // Nor tell it: whoever signed in by then would be the one telling.
  expect(told.size).toBe(0)
  expect(await latestCode(film.person)).toBeUndefined()
})
