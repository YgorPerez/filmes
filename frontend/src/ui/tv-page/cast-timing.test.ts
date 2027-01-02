// @vitest-environment happy-dom
// Controlled Cast baseline (#4485). The only shared clock is the fixture's.
// The sender and receiver each measure from a local origin.
import { afterEach, beforeEach, expect, test, vi } from 'vite-plus/test'
import { liveController } from '@filmes/finder/live'
import { receiver } from '@filmes/finder/receiver'
import type { TvTrouble } from '#/content/tv-trouble'
import { Stage } from './stage'
import { followKeys } from './keys'
import { tvSite } from './site'
import { titleSources } from './converted-sources'
import { fakeCast, fakeReceiver, isStart } from '../../../test/fake-cast'
import { receiverTiming } from '../../../test/cast-timing'
import { castLink } from '../cast-link'
import { convertedFilm } from './converted-film'
import { readMessages } from './words'
import { castTv } from './cast'

beforeEach(() => {
  conversions = []
  vi.useFakeTimers()
})
afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

const wait = (ms: number) => new Promise<void>((done) => setTimeout(done, ms))
const advance = (ms: number) => vi.advanceTimersByTimeAsync(ms)

// The real converter adapter opens a MediaSource, but its first fetch stays
// pending until the receiver aborts it. No fixture timer decides the retry.
function silentConverter() {
  class Media extends EventTarget {
    static isTypeSupported = () => true
    addSourceBuffer = () => ({ buffered: { length: 0 } })
  }
  vi.stubGlobal('MediaSource', Media)
  vi.spyOn(URL, 'createObjectURL').mockImplementation((media) => {
    queueMicrotask(() =>
      (media as MediaSource).dispatchEvent(new Event('sourceopen')),
    )
    return 'blob:film'
  })
}

function controlledVideo(
  canplay = 60,
  video = document.createElement('video'),
  duration = 900,
) {
  let paused = true
  let position = 0
  Object.defineProperties(video, {
    src: { writable: true, value: '' },
    videoWidth: { value: 1280 },
    paused: { get: () => paused },
    currentTime: {
      configurable: true,
      get: () => position,
      set: (time: number) => {
        position = time
        video.dispatchEvent(new Event('seeking'))
      },
    },
    duration: { value: duration },
    readyState: { value: 4, configurable: true },
  })
  // The start of the film is watched beside these measures (#4328).
  const waiting = new Map<number, VideoFrameRequestCallback>()
  let handles = 0
  video.requestVideoFrameCallback = (callback) => {
    waiting.set(++handles, callback)
    return handles
  }
  video.cancelVideoFrameCallback = (handle) => void waiting.delete(handle)
  video.pause = () => {
    paused = true
  }
  video.load = () => {
    if (video.src === 'blob:film') return
    const fire = (type: string, ms: number) =>
      setTimeout(() => video.dispatchEvent(new Event(type)), ms)
    fire('loadedmetadata', 30)
    fire('seeked', 50)
    fire('canplay', canplay)
  }
  video.play = async () => {
    paused = false
    await wait(10)
    video.dispatchEvent(new Event('playing'))
  }
  const frame = (mediaTime: number) => {
    const due = [...waiting.values()]
    waiting.clear()
    for (const present of due)
      present(performance.now(), { mediaTime } as VideoFrameCallbackMetadata)
  }
  return { video, frame }
}

function copyHeight(alternative: string, next: number) {
  if (/^uhd(-more|-fetch-down)?$/u.test(alternative) && next === 1) return 2160
  if (alternative === 'uhd-low') return next === 1 ? 2160 : 720
  if (alternative === 'uhd-lower-ready') return [2160, 720, 1080][next - 1]
  if (alternative === 'uhd-twice') return next === 3 ? 1080 : 2160
  if (alternative === 'rises') return next === 1 ? 1080 : 2160
  if (alternative === 'rises-unknown') return next === 1 ? undefined : 2160
  if (alternative === 'limited') return 720
  if (alternative === 'limited-over' && next === 1) return 720
  if (alternative === 'lower' && next === 2) return 720
  return 1080
}

function copyId(alternative: string, next: number) {
  if (alternative === 'same-file') return 'a'.repeat(64)
  return alternative === 'stops-link' ? String(next).repeat(64) : undefined
}

/** The copies that the debrid has to download before they play. */
const FETCHED: Record<string, number> = {
  'uhd-next-fetched': 2,
  'uhd-lower-ready': 3,
  'uhd-none-ready': 2,
  'uhd-fetch-down': 2,
}

function listedCopies(alternative: string) {
  const audio = (next: number) =>
    alternative === 'direct'
      ? undefined
      : [next === 2 && alternative.startsWith('foreign') ? 'fr' : 'en']
  const rows: Record<string, number[]> = {
    'foreign-then-direct': [1, 2, 3],
    'silent-winner': [1, 2, 3],
    'uhd-twice': [1, 2, 3],
    'uhd-low': [1, 2, 3, 4, 5],
    'uhd-next-fetched': [1, 2, 3],
    'uhd-lower-ready': [1, 2, 3],
    'uhd-fetch-down': Array.from({ length: 30 }, (_, at) => at + 1),
  }
  return (rows[alternative] ?? [1, 2]).map((next) => ({
    next,
    resolution: copyHeight(alternative, next),
    ambiguousAudio: (next === 2 && alternative === 'ambiguous') || undefined,
    fileId: copyId(alternative, next),
    codec: 'H.264',
    audio: audio(next),
    camera: (next === 2 && alternative === 'camera') || undefined,
    toFetch: FETCHED[alternative] === next || undefined,
    release: 'Private.AAC',
  }))
}

function grant(alternative: string, place?: object) {
  return Response.json({
    place,
    household: 'home',
    playback: true,
    profiles: [
      {
        person: 'bruno',
        playbackProfile: {
          preferredAudioLanguage: 'original',
          fallbackAudioLanguage: 'en',
          maxResolution:
            alternative.startsWith('uhd') || alternative.startsWith('rises')
              ? 2160
              : alternative.startsWith('limited')
                ? 720
                : 1080,
          subtitleLanguage: 'pt-BR',
          subtitleFallbacks: [],
        },
      },
    ],
  })
}

function copyResolver(
  silent: boolean,
  alternative: string,
  resolving: AbortSignal[],
) {
  let copies = 0
  return async function resolve(
    signal: AbortSignal,
    sent: RequestInit['body'],
  ) {
    resolving.push(signal)
    await wait(200)
    const { manual, from, list } = JSON.parse(sent as string) as {
      manual?: boolean
      from: number
      list?: boolean
    }
    const sourceDetails = listedCopies(alternative)
    if (list)
      return Response.json({
        sources: sourceDetails.map(({ next }) => next),
        sourceDetails,
      })
    // The second request is the first one beside the silent file.
    if (alternative === 'uhd-fetch-down' && resolving.length === 2)
      return new Response('<html>', { status: 502 })
    // A file asked for by name leaves the queue where it is.
    if (manual && /^uhd|^foreign-then/u.test(alternative))
      return Response.json({
        url: `https://private.example/${from + 1}.mp4`,
        next: from + 1,
        sourceDetails,
      })
    if (alternative.startsWith('uhd-down') && resolving.length === 2) {
      if (alternative === 'uhd-down-502')
        return new Response('<html>', { status: 502 })
      throw alternative === 'uhd-down-timeout'
        ? new DOMException('', 'TimeoutError')
        : new TypeError()
    }
    copies++
    if (
      copies === 2 &&
      ['no_source', 'file_restricted', 'preparing'].includes(alternative)
    )
      return Response.json({ error: alternative }, { status: 409 })
    if (copies === 2 && alternative === 'network') throw new TypeError()
    if (copies > sourceDetails.length)
      return new Response(null, { status: 404 })
    return Response.json({
      url: 'https://private.example/direct.mp4',
      next: copies,
      fileId: copyId(alternative, copies),
      ...(alternative.startsWith('stops') && { originalAudio: ['en'] }),
      ...(silent && copies === 1 && { download: 'private', remux: true }),
      ...(alternative === 'uhd-more'
        ? { more: true, sourceDetails: sourceDetails.slice(0, 1) }
        : { sourceDetails }),
    })
  }
}

/** What the receiver counts of its conversions (#4758), in the last test. */
let conversions: object[] = []

function outcome(body: RequestInit['body'], troubles: TvTrouble[]) {
  const report = JSON.parse(body as string) as
    | TvTrouble
    | { conversion: object }
  if ('trouble' in report) troubles.push(report)
  // A count that fails must change nothing.
  if ('conversion' in report) {
    conversions.push(report.conversion)
    throw new TypeError()
  }
  return Response.json({})
}

function subtitles(alternative: string) {
  return Response.json({
    subtitles:
      alternative === 'subtitles'
        ? [
            { id: 'a', url: 'a.vtt', language: 'pt-BR', match: 'hash' },
            { id: 'copy', url: 'a.vtt', language: 'pt-BR', match: 'hash' },
            { id: 'b', url: 'b.vtt', language: 'pt-BR', match: 'imdb' },
          ]
        : [],
  })
}

async function receiverGrant(alternative: string) {
  if (alternative !== 'delayed') return grant(alternative)
  await wait(300)
  return grant(alternative, {
    status: 200,
    body: { position: 60_000, revisions: [7] },
  })
}

function receiverRequests(
  silent: boolean,
  alternative: string,
  resolving: AbortSignal[],
  writes: unknown[],
  troubles: TvTrouble[],
): typeof fetch {
  const resolve = copyResolver(silent, alternative, resolving)
  async function position(body: RequestInit['body']) {
    if (alternative === 'delayed') await wait(300)
    if (typeof body !== 'string') throw new Error('Expected a JSON request')
    if (body.includes('"position"')) writes.push(body)
    return Response.json({ position: 60_000, revisions: [1] })
  }
  return async (url, options = {}) => {
    switch (url) {
      case '/api/tv/desfecho':
        return outcome(options.body, troubles)
      case '/api/tv/perfis':
      case '/api/tv/receber':
        return receiverGrant(alternative)
      case '/api/tv/posicao':
        return position(options.body)
      case '/api/tv/legendas':
        return subtitles(alternative)
      case '/api/tv/conversao':
        await wait(50)
        return Response.json({
          download: 'private',
          duration: 900,
          url: 'https://converter.example/{audio}/{quality}.{format}',
          audio: [{ track: 'eng1', language: 'eng' }],
        })
      case '/api/tv/resolver':
        return resolve(options.signal!, options.body)
      default:
        return Response.json({ subtitles: [] })
    }
  }
}

async function connectSender(
  cast: ReturnType<typeof fakeCast>,
  pieces: AbortSignal[],
  episode?: object,
) {
  vi.stubGlobal('fetch', async (url: string, options: RequestInit) => {
    if (isStart(options.body)) return new Response(null, { status: 204 })
    if (url === '/api/tv/transmissao') return Response.json({ code: 'private' })
    pieces.push(options.signal!)
    return new Promise<Response>((_, reject) => {
      options.signal!.addEventListener('abort', () =>
        reject(new DOMException('', 'AbortError')),
      )
    })
  })
  const { connection, connect } = castLink(
    { household: 'home', person: 'bruno' },
    cast.context,
    () => ({ title: 'Private' }),
  )
  const { link } = connection
  link.follow(connection.viewer)
  const select = cast.context.requestSession
  cast.context.requestSession = async () => {
    await wait(100)
    return select()
  }
  const selected = performance.now()
  const connecting = connect().then((result) => ({
    result,
    connectionMs: performance.now() - selected,
  }))
  await advance(100)
  const { result, connectionMs } = await connecting
  expect(result).toEqual({ is: 'connected' })
  link.control(link.state().tvs![0]!.id)
  link.send({ type: 'title', film: 'tt9000101', ...episode })
  await advance(0)
  return { connectionMs, link }
}

function installProbe(
  alternative: string,
  probes: HTMLMediaElement[],
  observe: (video: HTMLVideoElement) => void,
) {
  silentConverter()
  vi.spyOn(HTMLMediaElement.prototype, 'src', 'set').mockImplementation(
    function (this: HTMLMediaElement, value: string) {
      this.setAttribute('src', value)
    },
  )
  vi.spyOn(HTMLMediaElement.prototype, 'load').mockImplementation(function (
    this: HTMLMediaElement,
  ) {
    if (!this.getAttribute('src')) return
    probes.push(this)
    if (alternative === 'stalled') return
    if (alternative === 'failed') {
      this.dispatchEvent(new Event('error'))
      return
    }
    const video = this as HTMLVideoElement
    if (alternative === 'clamped') {
      Object.defineProperties(video, {
        currentTime: {
          get: () => 2,
          set: () => {
            // This device ignores the requested seek.
          },
        },
        duration: { value: 900 },
        videoWidth: { value: 1280 },
      })
      video.dispatchEvent(new Event('loadedmetadata'))
      video.dispatchEvent(new Event('canplay'))
      return
    }
    observe(video)
  })
}

function mediaCalls(element: HTMLVideoElement) {
  return { play: vi.spyOn(element, 'play'), load: vi.spyOn(element, 'load') }
}

async function baseline(
  silent = false,
  alternative = 'direct',
  deviceMemory = 4,
  episode?: object,
) {
  vi.stubGlobal('navigator', { deviceMemory, hardwareConcurrency: 4 })
  const resolving: AbortSignal[] = []
  const probes: HTMLMediaElement[] = []
  const pieces: AbortSignal[] = []
  const writes: unknown[] = []
  const troubles: TvTrouble[] = []
  const cast = fakeCast()
  const { context, on } = fakeReceiver(cast)
  const { video, frame } = controlledVideo(
    alternative === 'stalled' ? 6000 : Number(alternative) || 60,
  )
  video.className = 'castMediaElement'
  const screen = document.createElement('div')
  screen.append(video)
  const line = document.createElement('span')
  const timing = receiverTiming(
    video,
    line,
    receiverRequests(silent, alternative, resolving, writes, troubles),
    () => performance.now() + 50_000,
  )
  const calls: ReturnType<typeof mediaCalls>[] = []
  let present = frame
  if (silent || alternative.startsWith('stops'))
    installProbe(alternative, probes, (element) => {
      present = controlledVideo(
        Number(alternative) || 60,
        element,
        alternative === 'stops-short' ? 600 : 900,
      ).frame
      if (alternative === 'stops' || alternative === 'stops-dub')
        Object.assign(element, {
          audioTracks: [
            {
              language: alternative === 'stops' ? 'en' : 'pt-BR',
              enabled: true,
            },
          ],
        })
      calls.push(mediaCalls(element))
      timing.probe(element)
      element.load()
    })
  castTv({
    readMessages,
    context,
    film: async () => convertedFilm,
    player: timing.player,
    request: timing.request,
    show: { casting: () => undefined, stage: () => undefined },
    dress: () => undefined,
  })
  const { connectionMs, link } = await connectSender(cast, pieces, episode)
  return {
    screen,
    line,
    calls,
    resolving,
    troubles,
    probes,
    pieces,
    writes,
    connectionMs,
    timing,
    video,
    frame: (time: number) => present(time),
    on,
    link,
    cast,
  }
}

/** From the choice of a device to the picture: the receiver takes `boot` ms to
 * start, and the server `takes` to find the file. `tells`: Chrome says that
 * the session is starting. */
async function coldStart(boot: number, takes: number, tells: boolean) {
  const cast = fakeCast()
  cast.device.tells = tells
  cast.device.boots = wait(boot)
  const { context } = fakeReceiver(cast)
  const { video } = controlledVideo()
  const searches: number[] = []
  /** The server's side of it (`platform/cast-early.ts`). */
  const early = new Map<string, Promise<void>>()
  const search = () => {
    searches.push(performance.now() - chosen)
    return wait(takes)
  }
  vi.stubGlobal('fetch', async (_: string, { body }: { body: string }) => {
    if (isStart(body)) return new Response(null, { status: 204 })
    const code = `code-${early.size}`
    if (body.includes('"early"')) early.set(code, search())
    return Response.json({ code })
  })
  const site = receiverRequests(false, 'direct', [], [], [])
  const timing = receiverTiming(
    video,
    document.createElement('span'),
    async (url, options) => {
      if (url !== '/api/tv/resolver') return site(url, options)
      await (early.get('code-0') ?? search())
      return Response.json({
        url: 'https://private.example/direct.mp4',
        next: 1,
        sourceDetails: listedCopies('direct'),
      })
    },
  )
  castTv({
    readMessages,
    context,
    player: timing.player,
    request: timing.request,
    show: { casting: () => undefined, stage: () => undefined },
    dress: () => undefined,
  })
  const { connection, connect } = castLink(
    { household: 'home', person: 'bruno' },
    cast.context,
    () => ({ title: 'Private' }),
  )
  const { link } = connection
  link.follow(connection.viewer)
  const title = { film: 'tt9000101', position: 60_000 }
  const chosen = performance.now()
  let playing: number | undefined
  video.addEventListener('playing', () => {
    playing ??= performance.now() - chosen
  })
  void connect(() => title).then(() => {
    link.control(link.state().tvs![0]!.id)
    link.send({ type: 'title', ...title })
  })
  await advance(boot + takes + 1000)
  return { searches, playing }
}

test('the search runs once, and only after the receiver started', async () => {
  const once = { searches: [2000], playing: 3170 }
  expect(await coldStart(2000, 1100, false)).toEqual(once)
  // Chrome says nothing while the receiver starts (#4325), so the early code
  // cannot use that time.
  expect(await coldStart(2000, 1100, true)).toEqual(once)
})

test('a film resumes with the grant without a second round trip for its place', async () => {
  const { timing, video, on, writes } = await baseline(false, 'delayed')
  await advance(900)
  expect(video.currentTime).toBe(60)
  expect(timing.copies[0]?.open).toBe(500)
  expect(timing.requests).toEqual([
    { stage: 'receber', at: 0, ms: 300 },
    { stage: 'resolver', at: 300, ms: 200 },
  ])
  on.event('shutdown')
  await advance(300)
  expect(writes).toEqual([expect.stringContaining('"revisions":[7]')])
})

test('direct resume credits the first moving picture after canplay and before sound', async () => {
  const { connectionMs, timing, video, frame, link } = await baseline()
  expect(connectionMs).toBe(100)
  await advance(270)
  expect(video.currentTime).toBe(60)
  expect(link.state().frame).toMatchObject({ playing: true, position: 60_000 })
  expect(timing.requests).toEqual([
    { stage: 'receber', at: 0, ms: 0 },
    { stage: 'posicao', at: 0, ms: 0 },
    { stage: 'resolver', at: 0, ms: 200 },
  ])
  expect(timing.copies).toEqual([
    {
      converted: false,
      open: 200,
      metadata: 230,
      seeking: 230,
      seeked: 250,
      canplay: 260,
      playing: 270,
      motion: null,
      audio: null,
    },
  ])
  frame(60)
  await advance(40)
  frame(60)
  expect(timing.copies[0]?.motion).toBeNull()
  expect(timing.copies[0]?.firstFrame).toBeUndefined()
  await advance(40)
  frame(60.04)
  await advance(0)
  expect(timing.copies[0]).toMatchObject({
    firstFrame: 150,
    motion: 350,
    audio: null,
  })
  await advance(10)
  timing.audio()
  expect(timing.copies[0]?.audio).toBe(360)
})

test('a silent conversion yields to a ready direct copy even across a sender reconnect', async () => {
  const { timing, video, on, cast, link, frame, pieces, probes, troubles } =
    await baseline(true)
  await advance(2250)
  expect(timing.copies).toHaveLength(1)
  cast.reconnect()
  link.control(link.state().tvs![0]!.id)
  on.event('senderconnected')
  await advance(270)
  expect(pieces[0]?.aborted).toBe(true)
  expect(troubles).toEqual([])
  expect(probes[0]?.currentTime).toBe(60)
  expect(video.currentTime).toBe(0)
  expect(link.state().frame).toMatchObject({ playing: true, position: 60_000 })
  expect(timing.requests).toEqual([
    { stage: 'receber', at: 0, ms: 0 },
    { stage: 'posicao', at: 0, ms: 0 },
    { stage: 'resolver', at: 0, ms: 200 },
    { stage: 'conversao', at: 200, ms: 50 },
    { stage: 'resolver', at: 2250, ms: 200 },
  ])
  expect(timing.copies).toEqual([
    {
      converted: true,
      open: 250,
      motion: null,
      audio: null,
    },
    {
      converted: false,
      open: 2450,
      metadata: 2480,
      seeking: 2480,
      seeked: 2500,
      canplay: 2510,
      playing: 2520,
      motion: null,
      audio: null,
    },
  ])
  frame(60)
  await advance(40)
  frame(60.04)
  await advance(10)
  timing.audio()
  expect(timing.copies[1]).toMatchObject({
    firstFrame: 110,
    motion: 2560,
    audio: 2570,
  })
})

test('a rejected voice leaves the next direct copy a turn before conversion times out', async () => {
  const { probes, link, pieces, resolving } = await baseline(
    true,
    'foreign-then-direct',
  )
  await advance(3000)
  expect(resolving).toHaveLength(3)
  expect(probes).toHaveLength(1)
  expect(pieces[0]?.aborted).toBe(true)
  expect(link.state().frame).toMatchObject({
    playing: true,
    position: 60_000,
    source: 3,
  })
})

test.each(['limited', 'lower'])(
  'an automatic 720p copy can take over within the profile limit (%s)',
  async (mode) => {
    const { probes, link } = await baseline(true, mode)
    await advance(3000)
    expect(probes).toHaveLength(1)
    expect(link.state().frame).toMatchObject({ source: 2, position: 60_000 })
  },
)

test.each(['foreign', 'ambiguous', 'limited-over', 'same-file', 'camera'])(
  'a %s copy cannot displace a slow conversion',
  async (mode) => {
    const { probes, timing } = await baseline(true, mode)
    await advance(8000)
    expect(probes).toHaveLength(0)
    expect(timing.copies).toMatchObject([{ converted: true }])
  },
)

test('the receiver counts every wait without rounding to the next sample', async () => {
  const { video, frame, probes, resolving } = await baseline(false, 'stops')
  await advance(1500)
  // A picture that never moved is left as one without a first frame (#5770).
  frame(60)
  await advance(40)
  frame(60.04)
  for (let i = 0; i < 32; i++) {
    expect(probes).toHaveLength(0)
    Object.defineProperty(video, 'readyState', { value: 2 })
    video.dispatchEvent(new Event('waiting'))
    await advance(250)
    Object.defineProperty(video, 'readyState', { value: 4 })
    video.dispatchEvent(new Event('playing'))
    await advance(250)
  }
  await advance(1000)
  expect(probes).toHaveLength(1)
  expect(resolving).toHaveLength(2)
})

/** Short stops, and the copy opened for them is there only as the film moves. */
async function stopsBeforeTheCopy() {
  const started = await baseline(false, 'stops')
  const stands = (is: boolean) =>
    Object.defineProperty(started.video, 'readyState', { value: is ? 2 : 4 })
  await advance(1460)
  // A picture that never moved is left as one without a first frame (#5770).
  started.frame(60)
  await advance(40)
  started.frame(60.04)
  for (let i = 0; i < 4; i++) {
    stands(true)
    await advance(2000)
    stands(false)
    await advance(1000)
  }
  expect(started.probes).toHaveLength(1)
  expect(started.link.state().frame).toMatchObject({
    source: 1,
    playing: true,
  })
  expect(started.resolving).toHaveLength(2)
  return { ...started, stands }
}

test('a copy for short stops waits for the next one, with the link it has', async () => {
  const { probes, link, resolving, stands } = await stopsBeforeTheCopy()
  expect(probes[0]!.hasAttribute('src')).toBe(true)
  stands(true)
  await advance(1000)
  expect(link.state().frame).toMatchObject({ source: 2, playing: true })
  expect(resolving).toHaveLength(2)
})

test('a receiver with room for one film asks for the next link as it stands, and then plays it', async () => {
  const { video, probes, link, resolving } = await baseline(
    false,
    'stops-link',
    2,
  )
  await advance(1500)
  Object.defineProperty(video, 'readyState', { value: 2 })
  await advance(12_000)
  Object.defineProperty(video, 'readyState', { value: 4 })
  await advance(2000)
  expect(probes).toHaveLength(0)
  expect(resolving).toHaveLength(2)
  expect(link.state().frame).toMatchObject({ source: 2, position: 60_000 })
})

test('a copy for short stops closes when the film stands no more', async () => {
  const { probes, link, frame } = await stopsBeforeTheCopy()
  for (let second = 1; second <= 31; second++) {
    frame(60 + second)
    await advance(1000)
  }
  expect(probes[0]!.hasAttribute('src')).toBe(false)
  expect(link.state().frame).toMatchObject({ source: 1, playing: true })
})

test('a receiver still stalled when the original is ready resumes at the saved position', async () => {
  const { video, probes, link, resolving } = await baseline(false, 'stops')
  await advance(1500)
  Object.defineProperty(video, 'readyState', { value: 2 })
  await advance(9000)
  expect(probes).toHaveLength(1)
  expect(link.state().frame).toMatchObject({
    source: 2,
    playing: true,
    position: 60_000,
  })
  expect(resolving).toHaveLength(2)
})

test.each(['stops-dub', 'stops-unverified'])(
  'a receiver keeps the original during %s',
  async (mode) => {
    const { video, probes, link, troubles } = await baseline(false, mode)
    await advance(1500)
    Object.defineProperty(video, 'readyState', { value: 2 })
    await advance(9000)
    expect(probes).toHaveLength(1)
    expect(link.state().frame).toMatchObject({ source: 1 })
    expect(troubles).toContainEqual(
      expect.objectContaining({ reason: 'voice_unavailable' }),
    )
  },
)

test('a shorter original cannot take over after a continuous receiver stall', async () => {
  const { video, probes, troubles } = await baseline(false, 'stops-short')
  await advance(1500)
  Object.defineProperty(video, 'readyState', { value: 2 })
  await advance(9000)
  expect(probes).toHaveLength(1)
  expect(video.paused).toBe(false)
  expect(troubles).toContainEqual(
    expect.objectContaining({ reason: 'wrong_length' }),
  )
})

test('a foreground failure during resolution reuses the pending request', async () => {
  const { video, resolving, link } = await baseline(true, 'english')
  await advance(2300)
  video.setAttribute('src', 'blob:film')
  video.dispatchEvent(new Event('error'))
  await advance(500)
  expect(resolving).toHaveLength(2)
  expect(link.state().frame).toMatchObject({ playing: true, position: 60_000 })
})

test('a converter that fails during preparation does not lose the direct copy', async () => {
  const { timing, video, link } = await baseline(true, 'english')
  await advance(2480)
  video.setAttribute('src', 'blob:film')
  video.dispatchEvent(new Event('error'))
  await advance(500)
  expect(link.state().frame).toMatchObject({ playing: true, position: 60_000 })
  expect(
    timing.requests.filter(({ stage }) => stage === 'resolver'),
  ).toHaveLength(2)
})

test('shutdown before the first file arrives cancels startup without opening video', async () => {
  const { resolving, timing, on } = await baseline()
  await advance(50)
  on.event('shutdown')
  await advance(300)
  expect(resolving[0]?.aborted).toBe(true)
  expect(timing.copies).toEqual([])
})

test('a silent conversion is counted once, and the next file plays all the same (#4758)', async () => {
  const { link } = await baseline(true, 'stalled')
  await advance(27_000)
  expect(conversions).toEqual([
    { mode: 'cast', ended: 'silent', ms: 20_000, wait: 20, waiting: false },
  ])
  expect(link.state().frame).toMatchObject({ playing: true })
})

test('a conversion that a direct copy beat, or that she closed, is no failure (#4758)', async () => {
  await baseline(true)
  await advance(3000)
  expect(conversions).toMatchObject([{ ended: 'replaced' }])
  conversions = []
  const { on } = await baseline(true, 'closing')
  await advance(1000)
  on.event('shutdown')
  await advance(100)
  expect(conversions).toMatchObject([{ ended: 'left' }])
})

test('shutdown aborts both requests and ignores a late resolution', async () => {
  const { resolving, pieces, probes, timing, on, writes } = await baseline(
    true,
    'closing',
  )
  await advance(2300)
  expect(resolving[1]?.aborted).toBe(false)
  on.event('shutdown')
  await advance(30_000)
  expect(resolving[1]?.aborted).toBe(true)
  expect(pieces[0]?.aborted).toBe(true)
  expect(probes).toHaveLength(0)
  expect(timing.copies).toMatchObject([{ converted: true }])
  expect(writes).toEqual([])
})

test.each(['stalled', 'failed'])(
  'a %s direct probe leaves the conversion in charge',
  async (mode) => {
    const { probes, video, timing, pieces, writes, link } = await baseline(
      true,
      mode,
    )
    await advance(3000)
    expect(probes).toHaveLength(1)
    expect(pieces[0]?.aborted).toBe(false)
    video.dispatchEvent(new Event('loadedmetadata'))
    video.dispatchEvent(new Event('canplay'))
    await advance(20)
    probes[0]!.dispatchEvent(new Event('canplay'))
    await advance(6000)
    expect(link.state().frame).toMatchObject({
      playing: true,
      position: 60_000,
    })
    expect(timing.copies).toMatchObject([{ converted: true, playing: 3010 }])
    expect(probes[0]!.hasAttribute('src')).toBe(false)
    expect(writes).toEqual([])
  },
)

test('a stalled probe releases its connection for a full foreground retry', async () => {
  const { timing, probes, pieces, link } = await baseline(true, 'stalled')
  await advance(19_500)
  expect(probes[0]?.hasAttribute('src')).toBe(true)
  expect(pieces.map((signal) => signal.aborted)).toEqual([true, false])
  await advance(7500)
  expect(probes[0]?.hasAttribute('src')).toBe(false)
  expect(timing.copies).toMatchObject([
    { converted: true, failedAfter: 20_000 },
    { converted: false, playing: 26_260 },
  ])
  expect(link.state().frame).toMatchObject({ playing: true, position: 60_000 })
})

test('an automatic retry never starts a camera recording after a silent conversion', async () => {
  const { timing, probes } = await baseline(true, 'camera')
  await advance(22_000)
  expect(probes).toHaveLength(0)
  expect(timing.copies).toMatchObject([
    { converted: true, failedAfter: 20_000 },
  ])
})

test('a seek between presented frames is not evidence of moving video', async () => {
  const { video, timing, frame } = await baseline()
  await advance(270)
  frame(60)
  video.dispatchEvent(new Event('seeking'))
  video.dispatchEvent(new Event('seeked'))
  frame(300)
  expect(timing.copies[0]).toMatchObject({
    motion: null,
    audio: null,
    seeked: 250,
  })
  await advance(40)
  frame(300.04)
  expect(timing.copies[0]?.motion).toBe(310)
})

test('without presentation callbacks or an audio witness onset remains unknown', async () => {
  const { video, timing } = await baseline()
  Object.defineProperty(video, 'requestVideoFrameCallback', {
    value: undefined,
  })
  await advance(10_270)
  expect(timing.copies).toMatchObject([
    { playing: 270, motion: null, audio: null },
  ])
})

test('a clamped probe and a foreground reset cannot replace saved progress', async () => {
  const { timing, writes, video } = await baseline(true, 'clamped')
  await advance(3000)
  expect(timing.copies).toMatchObject([{ converted: true }])
  video.dispatchEvent(new Event('loadedmetadata'))
  video.currentTime = 0
  video.dispatchEvent(new Event('canplay'))
  await advance(300)
  expect(timing.copies).toMatchObject([
    { failedAfter: 2750 },
    { converted: false, playing: 3070 },
  ])
  expect(writes).toEqual([])
})

test('a failed speculative request is reported once when conversion wins', async () => {
  const { video, troubles } = await baseline(true, 'network')
  await advance(3000)
  video.dispatchEvent(new Event('loadedmetadata'))
  video.dispatchEvent(new Event('canplay'))
  await advance(100)
  expect(troubles).toEqual([{ trouble: 'source', reason: 'no_answer' }])
})

test.each([6000, 17_000])(
  'a direct copy ready after %i ms plays on the same element once',
  async (delay) => {
    const {
      screen,
      probes,
      video,
      link,
      frame,
      resolving,
      writes,
      pieces,
      timing,
      calls,
    } = await baseline(true, String(delay))
    await advance(2450 + delay + 10)
    expect(probes).toHaveLength(1)
    const winner = probes[0]!
    expect(screen.querySelector('.castMediaElement')).toBe(winner)
    expect(calls[0]!.play).toHaveBeenCalledTimes(1)
    expect(calls[0]!.load).toHaveBeenCalledTimes(1)
    expect(winner.currentTime).toBe(60)
    expect(timing.copies[1]).toMatchObject({
      open: 2450,
      canplay: 2450 + delay,
      playing: 2460 + delay,
    })
    expect(timing.copies[1]?.firstFrame).toBeUndefined()
    frame(60)
    await advance(40)
    frame(60.04)
    await advance(0)
    expect(timing.copies[1]).toMatchObject({
      firstFrame: delay + 50,
      motion: 2500 + delay,
    })
    expect(pieces[0]?.aborted).toBe(true)
    video.dispatchEvent(new Event('ended'))
    expect(link.state().frame).toMatchObject({
      playing: true,
      position: 60_000,
    })
    expect(resolving).toHaveLength(2)
    expect(writes).toEqual([])
  },
)

test('the sender seeks on the promoted element and saves that position once', async () => {
  const { probes, link, writes } = await baseline(true)
  await advance(2600)
  const state = link.state().frame
  if (state?.type !== 'state') throw new Error('Expected playback')
  const remote = liveController(link.send)
  remote.receive(state)
  remote.command(state, 'seek', 147_000)
  await advance(1600)
  expect(probes[0]?.currentTime).toBe(147)
  expect(writes).toEqual([expect.stringContaining('"position":147000')])
})

test('shutdown during a slow seek releases both players and ignores late readiness', async () => {
  const { probes, pieces, on, writes, calls } = await baseline(true, '17000')
  await advance(3000)
  on.event('shutdown')
  await advance(20_000)
  expect(pieces[0]?.aborted).toBe(true)
  expect(probes[0]?.hasAttribute('src')).toBe(false)
  expect(calls[0]!.play).not.toHaveBeenCalled()
  expect(writes).toEqual([])
})

test.each(['no_source', 'file_restricted', 'preparing'])(
  'a %s alternative leaves the original conversion playing',
  async (mode) => {
    const { probes, video, resolving, link } = await baseline(true, mode)
    await advance(3000)
    video.dispatchEvent(new Event('loadedmetadata'))
    video.dispatchEvent(new Event('canplay'))
    await advance(10_000)
    expect(probes).toEqual([])
    expect(resolving).toHaveLength(2)
    expect(link.state().frame).toMatchObject({
      playing: true,
      position: 60_000,
    })
  },
)

function browserStage(
  delay: number,
  episode = false,
  alternative = 'direct',
  silent = true,
) {
  const resolving: AbortSignal[] = []
  const probes: HTMLMediaElement[] = []
  const { video, frame } = controlledVideo()
  const screen = document.createElement('div')
  screen.append(video)
  const timing = receiverTiming(
    video,
    document.createElement('span'),
    receiverRequests(silent, alternative, resolving, [], []),
  )
  installProbe('direct', probes, (element) => {
    controlledVideo(delay, element)
    timing.probe(element)
    element.load()
  })
  vi.stubGlobal(
    'fetch',
    (_url: string, { signal }: RequestInit) =>
      new Promise<Response>((_, reject) => {
        signal!.addEventListener('abort', () =>
          reject(new DOMException('', 'AbortError')),
        )
      }),
  )
  const tv = receiver('home')
  const stage = new Stage({
    readMessages,
    receiver: tv,
    say: () => {},
    site: tvSite(timing.request),
    player: timing.player,
    capabilities: async () => ({}),
    sources: (ask, body) => titleSources(ask, body, async () => convertedFilm),
    named: { title: 'Private' },
    changed: () => {},
  })
  const keys = followKeys(video)
  keys.to(stage)
  tv.receive({
    type: 'opened',
    id: 'tv',
    remotes: [{ id: 'bb', name: 'Phone', connected: true }],
  })
  const title = {
    type: 'title' as const,
    film: 'tt9000101',
    chooser: 'bruno',
    controller: 'bb',
  }
  const step = tv.receive(
    episode
      ? { ...title, episodeId: 'tt9000601', season: 1, episode: 1 }
      : title,
  )
  if (step.act) stage.act(step.act)
  return { resolving, probes, timing, screen, stage, keys, video, frame }
}

test.each([6000, 17_000])(
  'TV browser keeps pointer and remote controls on the copy ready after %i ms',
  async (delay) => {
    const { resolving, probes, timing, screen, stage, keys } =
      browserStage(delay)
    await advance(2460 + delay)
    expect(timing.copies[1]).toMatchObject({ playing: 2460 + delay })
    expect(resolving).toHaveLength(2)
    expect(screen.firstChild).toBe(probes[0])
    stage.key('right')
    expect(probes[0]?.currentTime).toBe(70)
    probes[0]!.click()
    expect(probes[0]?.paused).toBe(true)
    keys.to(undefined)
    await stage.close()
  },
)

test('the direct winner receives the selected subtitles and reports them to the sender', async () => {
  const { probes, video, link } = await baseline(true, 'subtitles')
  await advance(2600)
  expect(video.querySelector('track')).toBeNull()
  const track = probes[0]!.querySelector('track')!
  expect(track.getAttribute('src')).toBe('a.vtt')
  track.dispatchEvent(new Event('load'))
  await advance(10)
  expect(link.state().frame).toMatchObject({ selectedSubtitles: 1 })
})

test('a promoted silent copy gives way once at its current position', async () => {
  const { probes, resolving, link, troubles } = await baseline(
    true,
    'silent-winner',
  )
  await advance(2490)
  const prepared = probes[0]!
  let bytes = 4096
  Object.defineProperties(prepared, {
    webkitAudioDecodedByteCount: { get: () => bytes },
    played: { value: { length: 1, start: () => 60, end: () => 65 } },
  })
  prepared.dispatchEvent(new Event('timeupdate'))
  await advance(200)
  prepared.currentTime = 65
  bytes = 0
  prepared.dispatchEvent(new Event('timeupdate'))
  prepared.dispatchEvent(new Event('timeupdate'))
  await advance(300)
  expect(resolving).toHaveLength(3)
  expect(troubles).toEqual([
    { trouble: 'file_stopped', reason: 'media_silent' },
  ])
  expect(link.state().frame).toMatchObject({
    source: 3,
    playing: true,
    position: 65_000,
  })
})

test('Cast reports a missing first byte once and stops both silent reads', async () => {
  const { pieces, troubles } = await baseline(true, 'stalled')
  await advance(21000)
  expect(pieces.map((signal) => signal.aborted)).toEqual([true, true])
  expect(troubles.filter(({ trouble }) => trouble === 'first_byte')).toEqual([
    {
      trouble: 'first_byte',
      reason: 'no_answer',
    },
  ])
})

test('a rejected subtitle skips duplicate files without replacing the promoted picture', async () => {
  const { probes, link } = await baseline(true, 'subtitles')
  await advance(2600)
  const video = probes[0]!
  const first = video.querySelector('track')!
  const source = video.src
  video.currentTime = 66
  first.dispatchEvent(new Event('error'))
  const second = video.querySelector('track')!
  expect(second?.getAttribute('src')).toBe('b.vtt')
  second.dispatchEvent(new Event('load'))
  first.dispatchEvent(new Event('error'))
  await advance(10)
  expect(link.state().frame).toMatchObject({ selectedSubtitles: 3 })
  expect(video.currentTime).toBe(66)
  expect(video.src).toBe(source)
})

test('empty WebVTT and a renderer failure leave the picture playing without subtitles', async () => {
  const { probes, link } = await baseline(true, 'subtitles')
  await advance(2600)
  const video = probes[0]!
  const first = video.querySelector('track')!
  Object.defineProperty(first, 'track', { value: { cues: [] } })
  first.dispatchEvent(new Event('load'))
  const second = video.querySelector('track')!
  expect(second?.getAttribute('src')).toBe('b.vtt')
  Object.defineProperty(second, 'track', {
    value: {
      get activeCues() {
        throw new Error('private')
      },
    },
  })
  second.dispatchEvent(new Event('load'))
  await advance(10)
  expect(video.querySelector('track')).toBeNull()
  expect(link.state().frame).toMatchObject({ selectedSubtitles: 0 })
  expect(video.paused).toBe(false)
})

test('Cast retries only during missing dialogue and exhausts without a new picture', async () => {
  const { probes, line, troubles, link } = await baseline(true, 'subtitles')
  await advance(2600)
  const video = probes[0]!
  const source = video.src
  const cue = {
    text: 'Oi',
    startTime: 65,
    endTime: 68,
    line: 'auto',
    position: 'auto',
    getCueAsHTML: () => document.createTextNode('Oi'),
  }
  const load = (activeCues: (typeof cue)[]) => {
    const element = video.querySelector('track')!
    const track = { cues: [cue], activeCues, mode: 'hidden' }
    Object.defineProperty(element, 'track', { value: track })
    element.dispatchEvent(new Event('load'))
    return element
  }
  const play = (start: number) => {
    for (const time of [start, start + 0.25, start + 0.5]) {
      Object.defineProperty(video, 'currentTime', {
        value: time,
        configurable: true,
      })
      video.dispatchEvent(new Event('timeupdate'))
    }
  }
  const first = load([])
  play(63)
  expect(video.querySelector('track')).toBe(first)
  play(65)
  expect(video.querySelector('track')?.getAttribute('src')).toBe('b.vtt')
  load([cue])
  play(66)
  expect(line.textContent).toBe('Oi')
  line.textContent = ''
  play(67)
  await advance(10)
  expect(troubles).toEqual([
    { trouble: 'subtitle', reason: 'subtitle_missing' },
  ])
  expect(link.state().frame).toMatchObject({ selectedSubtitles: 0 })
  expect(video.src).toBe(source)
  expect(video.paused).toBe(false)
})

test('the TV browser prepares exactly one alternative three seconds from the episode command', async () => {
  const { resolving, stage, keys, timing } = browserStage(60, true)
  await advance(2999)
  expect(resolving).toHaveLength(1)
  await advance(1)
  expect(resolving).toHaveLength(2)
  await advance(270)
  expect(timing.copies[1]).toMatchObject({ playing: 3270 })
  keys.to(undefined)
  await stage.close()
})

test('a ready 1080p plays on the TV without waiting for the silent 4K', async () => {
  const { stage, keys, video, screen, probes, resolving, frame } = browserStage(
    60,
    true,
    'uhd',
  )
  await advance(3260)
  expect(screen.firstChild).toBe(probes[0])
  expect(probes[0]!.currentTime).toBe(60)
  // The 4K that opens late changes nothing, and nothing else is asked.
  video.dispatchEvent(new Event('loadedmetadata'))
  video.dispatchEvent(new Event('canplay'))
  frame(60)
  frame(60.04)
  await advance(10_000)
  expect(screen.firstChild).toBe(probes[0])
  expect(probes[0]!.paused).toBe(false)
  expect(video.paused).toBe(true)
  expect(resolving).toHaveLength(2)
  keys.to(undefined)
  await stage.close()
})

test('an episode on Cast, which has no 4K, plays the 1080p at its place and stays in it', async () => {
  const { link, writes } = await baseline(true, 'uhd', 4, {
    episodeId: 'tt9000601',
    season: 1,
    episode: 1,
  })
  await advance(600)
  expect(link.state().frame).toMatchObject({
    source: 2,
    playing: true,
    position: 60_000,
  })
  await advance(8000)
  expect(link.state().frame).toMatchObject({ source: 2, playing: true })
  expect(writes).toEqual([])
})

test('a 4K that opened on the TV has one second to move before the ready 1080p', async () => {
  const { stage, keys, video, screen, probes } = await waitingForUhdMotion()
  await advance(979)
  expect(screen.firstChild).toBe(video)
  await advance(1)
  expect(screen.firstChild).toBe(probes[0])
  keys.to(undefined)
  await stage.close()
})

/** A film whose 4K the browser opens by itself, and says nothing. */
function silentFilm(alternative = 'uhd') {
  const browser = browserStage(60, false, alternative, false)
  browser.video.load = () => {}
  return browser
}

test('a film on the TV plays the 1080p beside a 4K that says nothing, at its place', async () => {
  const { stage, keys, video, screen, probes, resolving } = silentFilm()
  await advance(3000)
  expect(screen.firstChild).toBe(video)
  await advance(500)
  expect(screen.firstChild).toBe(probes[0])
  expect(probes[0]!.currentTime).toBe(60)
  video.dispatchEvent(new Event('loadedmetadata'))
  video.dispatchEvent(new Event('canplay'))
  await advance(10_000)
  expect(screen.firstChild).toBe(probes[0])
  expect([video, ...probes].filter((each) => !each.paused)).toEqual(probes)
  expect(resolving).toHaveLength(2)
  keys.to(undefined)
  await stage.close()
})

test('a film on the TV passes over a dub for the 1080p in the voice of the silent file', async () => {
  const { stage, keys, video, screen, probes, resolving } = silentFilm(
    'foreign-then-direct',
  )
  await advance(3800)
  // The list says that the other is a dub: no link of it is asked for.
  expect(resolving).toHaveLength(2)
  expect(probes).toHaveLength(1)
  expect(screen.firstChild).toBe(probes[0])
  expect(video.paused).toBe(true)
  keys.to(undefined)
  await stage.close()
})

/** The file of `silentFilm` says that data came, and holds `ranges`. */
function arrives(video: HTMLVideoElement, ranges: [number, number][]) {
  Object.defineProperty(video, 'buffered', {
    configurable: true,
    value: {
      length: ranges.length,
      start: (at: number) => ranges[at]![0],
      end: (at: number) => ranges[at]![1],
    },
  })
  video.dispatchEvent(new Event('progress'))
}

test.each<[string, (ms: number) => [number, number][]]>([
  ['its index, with no range yet', () => []],
  ['film at its place', (ms) => [[60, 60 + ms / 1000]]],
  [
    'film before the index at the end of the file',
    (ms) => [
      [60, 60 + ms / 1000],
      [890, 900],
    ],
  ],
])('a film on the TV keeps the 4K while data comes: %s', async (_, ranges) => {
  const { stage, keys, video, screen, probes, resolving } = silentFilm()
  await advance(300)
  video.dispatchEvent(new Event('loadedmetadata'))
  for (let ms = 250; ms < 4700; ms += 250) {
    arrives(video, ranges(ms))
    await advance(250)
  }
  video.dispatchEvent(new Event('canplay'))
  await advance(10_000)
  expect(screen.firstChild).toBe(video)
  expect(probes).toHaveLength(0)
  expect(resolving).toHaveLength(1)
  keys.to(undefined)
  await stage.close()
})

test('a film on the TV leaves a 4K whose range grows no more', async () => {
  const { stage, keys, video, screen, probes, resolving } = silentFilm()
  for (let ms = 0; ms < 2000; ms += 250) {
    arrives(video, [[60, 60 + ms / 1000]])
    await advance(250)
  }
  for (let ms = 0; ms < 2500; ms += 250) {
    expect(resolving).toHaveLength(1)
    arrives(video, [[60, 61.75]])
    await advance(250)
  }
  await advance(1000)
  expect(screen.firstChild).toBe(probes[0])
  expect(resolving).toHaveLength(2)
  keys.to(undefined)
  await stage.close()
})

/** The file in the foreground breaks. */
function breaks(video: HTMLVideoElement) {
  video.setAttribute('src', 'broken')
  video.dispatchEvent(new Event('error'))
}

test('a film on the TV asks for no link of the 720p that it would refuse beside the 4K', async () => {
  const { stage, keys, video, resolving } = silentFilm('uhd-low')
  await advance(3500)
  expect(resolving).toHaveLength(1)
  breaks(video)
  await advance(190)
  // The 720p has its turn now, as with nothing beside the 4K.
  expect(resolving).toHaveLength(2)
  keys.to(undefined)
  await stage.close()
})

test('a film on the TV goes past another 4K to the 1080p, which the queue keeps behind it', async () => {
  const { stage, keys, screen, probes, resolving } = silentFilm('uhd-twice')
  await advance(3600)
  expect(resolving).toHaveLength(2)
  expect(probes).toHaveLength(1)
  expect(screen.firstChild).toBe(probes[0])
  expect(probes[0]!.getAttribute('src')).toBe('https://private.example/3.mp4')
  keys.to(undefined)
  await stage.close()
})

/** A play on the TV whose first file says nothing: a film, an episode, and a
 * film that is converted. */
const silentPlays = [
  ['a film', false, false],
  ['an episode', true, false],
  ['a conversion', false, true],
] as const
function silentPlay(alternative: string, episode: boolean, converted: boolean) {
  const browser = browserStage(60, episode, alternative, converted)
  browser.video.load = () => {}
  return browser
}

test.each(silentPlays)(
  'beside %s on the TV, a file that the debrid would download is passed over for a ready one',
  async (_, episode, converted) => {
    const { stage, keys, screen, probes, resolving } = silentPlay(
      'uhd-next-fetched',
      episode,
      converted,
    )
    await advance(3600)
    expect(resolving).toHaveLength(2)
    expect(probes.map((probe) => probe.getAttribute('src'))).toEqual([
      'https://private.example/3.mp4',
    ])
    expect(screen.firstChild).toBe(probes[0])
    keys.to(undefined)
    await stage.close()
  },
)

test.each(silentPlays)(
  'beside %s on the TV, a list that is not whole is read before a file is asked for by its name',
  async (_, episode, converted) => {
    const { stage, keys, probes, resolving } = silentPlay(
      'uhd-more',
      episode,
      converted,
    )
    await advance(3800)
    // The first file, the whole list, and the 1080p of it.
    expect(resolving).toHaveLength(3)
    expect(probes.map((probe) => probe.getAttribute('src'))).toEqual([
      'https://private.example/2.mp4',
    ])
    keys.to(undefined)
    await stage.close()
  },
)

test.each(silentPlays)(
  'beside %s on the TV, a server that does not answer is asked for one file, which keeps its turn',
  async (_, episode, converted) => {
    const { stage, keys, video, probes, resolving } = silentPlay(
      'uhd-fetch-down',
      episode,
      converted,
    )
    await advance(6000)
    expect(resolving).toHaveLength(2)
    expect(probes).toHaveLength(0)
    breaks(video)
    await advance(5000)
    expect(probes[0]?.getAttribute('src')).toBe('https://private.example/3.mp4')
    keys.to(undefined)
    await stage.close()
  },
)

test.each(silentPlays)(
  'beside %s on the TV, with only a file to download left, nothing is asked for',
  async (_, episode, converted) => {
    const { stage, keys, resolving } = silentPlay(
      'uhd-none-ready',
      episode,
      converted,
    )
    await advance(4500)
    expect(resolving).toHaveLength(1)
    keys.to(undefined)
    await stage.close()
  },
)

test('a film on the TV asks for no 1080p to download past a ready 720p', async () => {
  const { stage, keys, resolving } = silentFilm('uhd-lower-ready')
  await advance(4500)
  expect(resolving).toHaveLength(1)
  keys.to(undefined)
  await stage.close()
})

test.each(
  silentPlays.flatMap(([name, episode, converted]) =>
    ['502', 'timeout', 'offline'].map(
      (how) => [name, how, episode, converted] as const,
    ),
  ),
)(
  'a request beside %s that got no answer (%s) is made again when the 4K fails',
  async (_, how, episode, converted) => {
    const { stage, keys, video, resolving } = silentPlay(
      'uhd-down-' + how,
      episode,
      converted,
    )
    await advance(3900)
    expect(resolving).toHaveLength(2)
    const opens = vi.fn<() => void>()
    video.load = opens
    breaks(video)
    await advance(1000)
    // An episode past its first seconds also asks for what opens beside this one.
    expect(resolving).toHaveLength(episode ? 4 : 3)
    expect(opens).toHaveBeenCalled()
    expect(video.src).toBe('https://private.example/direct.mp4')
    keys.to(undefined)
    await stage.close()
  },
)

test('a film on the TV asks no second time beside a silence for the 1080p that broke', async () => {
  const { stage, keys, screen, probes, resolving } = silentFilm('uhd-twice')
  await advance(3600)
  expect(screen.firstChild).toBe(probes[0])
  const winner = probes[0]! as HTMLVideoElement
  winner.load = () => {}
  breaks(winner)
  await advance(8000)
  // The other 4K has its turn, silent too, and the 1080p is not asked for.
  expect(resolving).toHaveLength(3)
  expect(probes).toHaveLength(1)
  keys.to(undefined)
  await stage.close()
})

test('a 1080p whose link did not open beside the silent 4K keeps its turn, by a new link', async () => {
  const { stage, keys, video, screen, probes, resolving } =
    silentFilm('uhd-twice')
  await advance(3420)
  breaks(probes[0] as HTMLVideoElement)
  await advance(500)
  expect(screen.firstChild).toBe(video)
  expect(resolving).toHaveLength(2)
  // Both 4Ks fail, and the queue still has the 1080p.
  for (const asked of [3, 4]) {
    breaks(video)
    await advance(500)
    expect(resolving).toHaveLength(asked)
  }
  expect(video.src).toBe('https://private.example/direct.mp4')
  keys.to(undefined)
  await stage.close()
})

test('a browser of the TV that loads nothing by itself is no silent 4K', async () => {
  const { stage, keys, video, screen, probes, resolving } = silentFilm()
  const at = (networkState: number, event: string) => {
    Object.defineProperty(video, 'networkState', {
      configurable: true,
      value: networkState,
    })
    video.dispatchEvent(new Event(event))
  }
  Object.defineProperty(video, 'readyState', { value: 0 })
  await advance(1000)
  at(1, 'suspend')
  await advance(9900)
  expect(resolving).toHaveLength(1)
  at(2, 'loadstart')
  await advance(2900)
  expect(resolving).toHaveLength(1)
  await advance(600)
  expect(screen.firstChild).toBe(probes[0])
  keys.to(undefined)
  await stage.close()
})

test('a browser of the TV that rests by mistake opens the ready file after ten seconds, and downloads none', async () => {
  const { stage, keys, video, probes, resolving } =
    silentFilm('uhd-next-fetched')
  Object.defineProperties(video, {
    networkState: { value: 1 },
    readyState: { value: 0 },
  })
  video.dispatchEvent(new Event('suspend'))
  await advance(9900)
  expect(resolving).toHaveLength(1)
  await advance(900)
  expect(resolving).toHaveLength(2)
  expect(probes.map((probe) => probe.getAttribute('src'))).toEqual([
    'https://private.example/3.mp4',
  ])
  keys.to(undefined)
  await stage.close()
})

test('leaving a film on the TV cancels what is asked for beside its silent 4K', async () => {
  const { stage, keys, probes, resolving } = silentFilm()
  await advance(3250)
  expect(resolving[1]!.aborted).toBe(false)
  keys.to(undefined)
  await stage.close()
  await advance(5000)
  expect(resolving[1]!.aborted).toBe(true)
  expect(probes).toHaveLength(0)
})

test('a film on the TV whose 4K breaks beside a silent file goes on at once', async () => {
  const { stage, keys, video, screen, probes, resolving } = silentFilm()
  vi.spyOn(HTMLMediaElement.prototype, 'load').mockImplementation(function (
    this: HTMLMediaElement,
  ) {
    if (this.getAttribute('src')) probes.push(this)
  })
  await advance(3450)
  expect(probes).toHaveLength(1)
  // The next file opens by the player of the page.
  const opens = vi.fn<() => void>()
  video.load = opens
  breaks(video)
  await advance(10)
  expect(opens).toHaveBeenCalledTimes(1)
  expect(probes[0]!.hasAttribute('src')).toBe(false)
  expect(screen.firstChild).toBe(video)
  expect(resolving).toHaveLength(2)
  keys.to(undefined)
  await stage.close()
})

test('a film on a Chromecast waits for its slow 1080p alone', async () => {
  const { resolving, video, screen, link } = await baseline(false, '5000')
  await advance(4500)
  expect(resolving).toHaveLength(1)
  await advance(2000)
  expect(screen.firstChild).toBe(video)
  expect(link.state().frame).toMatchObject({ source: 1, playing: true })
  expect(resolving).toHaveLength(1)
})

test('a film on the TV whose 4K opens asks for nothing beside it', async () => {
  const { stage, keys, video, screen, resolving } = browserStage(
    60,
    false,
    'uhd',
    false,
  )
  await advance(10_000)
  expect(screen.firstChild).toBe(video)
  expect(resolving).toHaveLength(1)
  keys.to(undefined)
  await stage.close()
})

test.each([
  ['rises', true],
  ['rises', false],
  ['rises-unknown', true],
  ['rises-unknown', false],
])(
  'on mobile data the TV opens no 4K beside a silent file: %s, episode %s',
  async (alternative, episode) => {
    vi.stubGlobal('navigator', { connection: { type: 'cellular' } })
    const { stage, keys, video, screen, probes } = browserStage(
      60,
      episode,
      alternative,
      episode,
    )
    video.load = () => {}
    await advance(7000)
    expect(probes).toHaveLength(0)
    expect(screen.firstChild).toBe(video)
    keys.to(undefined)
    await stage.close()
  },
)

test('with the 4K and the 1080p both slow to move, the TV changes once, keeps the place and plays one sound', async () => {
  const { stage, keys, video, screen, probes, resolving, frame } =
    await waitingForUhdMotion()
  const shown = new Set([screen.firstChild])
  let changes = 0
  let last = screen.firstChild
  for (let i = 0; i < 140; i++) {
    await advance(100)
    if (screen.firstChild !== last) changes++
    shown.add((last = screen.firstChild))
    expect([video, ...probes].filter((each) => !each.paused)).toHaveLength(1)
    expect((last as HTMLVideoElement).currentTime).toBe(60)
    // The 4K moves at last, with the 1080p already in its place.
    if (i === 30) {
      frame(60)
      frame(60.04)
    }
  }
  expect(changes).toBe(1)
  expect(shown).toEqual(new Set([video, probes[0]]))
  expect(resolving).toHaveLength(2)
  keys.to(undefined)
  await stage.close()
})

async function waitingForUhdMotion() {
  const browser = browserStage(300, true, 'uhd')
  await advance(3480)
  browser.video.dispatchEvent(new Event('loadedmetadata'))
  browser.video.dispatchEvent(new Event('canplay'))
  await advance(20)
  return browser
}

test('moving UHD releases the held TV copy', async () => {
  const { stage, keys, video, screen, probes, frame, resolving } =
    await waitingForUhdMotion()
  frame(60)
  frame(60.04)
  expect(probes[0]!.hasAttribute('src')).toBe(false)
  await advance(4000)
  expect(screen.firstChild).toBe(video)
  expect(resolving).toHaveLength(2)
  keys.to(undefined)
  await stage.close()
})

test('a UHD decoder failure immediately promotes the held TV copy', async () => {
  const { stage, keys, video, screen, probes, resolving } =
    await waitingForUhdMotion()
  video.setAttribute('src', 'blob:film')
  video.dispatchEvent(new Event('error'))
  await advance(20)
  expect(screen.firstChild).toBe(probes[0])
  expect(resolving).toHaveLength(2)
  keys.to(undefined)
  await stage.close()
})
