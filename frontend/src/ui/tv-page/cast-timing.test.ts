// @vitest-environment happy-dom
// Controlled Cast baseline (#4485). The only shared clock is the fixture's.
// The sender and receiver each measure from a local origin.
import { afterEach, beforeEach, expect, test, vi } from 'vite-plus/test'
import { liveController } from '@filmes/finder/live'
import { receiver } from '@filmes/finder/receiver'
import { Stage } from './stage'
import { followKeys } from './keys'
import { tvSite } from './site'
import { titleSources } from './converted-sources'
import { fakeCast, fakeReceiver } from '../../../test/fake-cast'
import { receiverTiming } from '../../../test/cast-timing'
import { castLink } from '../cast-link'
import { convertedFilm } from './converted-film'
import { readMessages } from './words'
import { castTv } from './cast'

beforeEach(() => {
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
) {
  let paused = true
  let position = 0
  Object.defineProperties(video, {
    src: { writable: true, value: '' },
    videoWidth: { value: 1280 },
    paused: { get: () => paused },
    currentTime: {
      get: () => position,
      set: (time: number) => {
        position = time
        video.dispatchEvent(new Event('seeking'))
      },
    },
    duration: { value: 900 },
    readyState: { value: 4 },
  })
  let present: VideoFrameRequestCallback | undefined
  video.requestVideoFrameCallback = (callback) => {
    present = callback
    return 1
  }
  video.cancelVideoFrameCallback = () => {
    present = undefined
  }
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
  const frame = (mediaTime: number) =>
    present?.(performance.now(), { mediaTime } as VideoFrameCallbackMetadata)
  return { video, frame }
}

function copyHeight(alternative: string, next: number) {
  if (alternative === 'limited') return 720
  if (alternative === 'limited-over' && next === 1) return 720
  if (alternative === 'lower' && next === 2) return 720
  return 1080
}

const THREE = [
  'foreign-then-direct',
  'silent-winner',
  'packed-three',
  'packed-then-direct',
]

function listedCopies(alternative: string) {
  const audio = (next: number) =>
    alternative === 'direct'
      ? undefined
      : [next === 2 && alternative.includes('foreign') ? 'fr' : 'en']
  return (THREE.includes(alternative) ? [1, 2, 3] : [1, 2]).map((next) => ({
    next,
    resolution: copyHeight(alternative, next),
    ambiguousAudio: (next === 2 && alternative === 'ambiguous') || undefined,
    fileId: alternative === 'same-file' ? 'a'.repeat(64) : undefined,
    codec: 'H.264',
    audio: audio(next),
    unplayable:
      (next === 2 && alternative === 'packed-unplayable') || undefined,
    camera: (next === 2 && alternative === 'camera') || undefined,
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
          maxResolution: alternative.startsWith('limited') ? 720 : 1080,
          subtitleLanguage: 'pt-BR',
          subtitleFallbacks: [],
        },
      },
    ],
  })
}

/** What the converter takes: the first copy, and the next one if packed. */
function packedCopy(alternative: string, copy: number) {
  if (copy > 1 && !alternative.startsWith('packed')) return undefined
  if (copy === 3 && alternative === 'packed-then-direct') return undefined
  const download = alternative === 'packed-same' ? 'private' : String(copy)
  return { download, remux: true }
}

function copyResolver(
  silent: boolean,
  alternative: string,
  resolving: AbortSignal[],
) {
  let copies = 0
  return async function resolve(signal: AbortSignal) {
    resolving.push(signal)
    await wait(copies === 2 && alternative === 'packed-slow-end' ? 8000 : 200)
    copies++
    if (
      copies === 2 &&
      ['no_source', 'file_restricted', 'preparing'].includes(alternative)
    )
      return Response.json({ error: alternative }, { status: 409 })
    if (copies === 2 && alternative === 'network') throw new TypeError()
    if (copies > listedCopies(alternative).length)
      return new Response(null, { status: 404 })
    return Response.json({
      url: 'https://private.example/direct.mp4',
      next: copies,
      ...(silent && packedCopy(alternative, copies)),
      sourceDetails: listedCopies(alternative),
    })
  }
}

function outcome(body: RequestInit['body'], troubles: unknown[]) {
  const report = JSON.parse(body as string) as {
    trouble?: string
  }
  if (report.trouble) troubles.push(report)
  return Response.json({})
}

function subtitles(alternative: string) {
  return Response.json({
    subtitles:
      alternative === 'subtitles'
        ? [{ id: 'a', url: 'a.vtt', language: 'pt-BR', match: 'hash' }]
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
  troubles: unknown[],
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
        return resolve(options.signal!)
      default:
        return Response.json({ subtitles: [] })
    }
  }
}

/** When each request to the converter sends its first byte, in ms from the
 * request, by its order from 1; none where it never does. */
type FirstByte = (request: number) => number | undefined

function firstByte(video: HTMLVideoElement, signal: AbortSignal) {
  if (signal.aborted) return
  video.dispatchEvent(new Event('loadedmetadata'))
  video.dispatchEvent(new Event('canplay'))
}

async function connectSender(
  cast: ReturnType<typeof fakeCast>,
  pieces: AbortSignal[],
  gives: (request: number, signal: AbortSignal) => void,
) {
  vi.stubGlobal('fetch', async (url: string, options: RequestInit) => {
    if (url === '/api/tv/transmissao') return Response.json({ code: 'private' })
    pieces.push(options.signal!)
    gives(pieces.length, options.signal!)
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
  link.send({ type: 'title', film: 'tt9000101' })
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
    if (['stalled', 'packed-then-direct'].includes(alternative)) return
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
  sends: FirstByte = () => undefined,
) {
  const resolving: AbortSignal[] = []
  const probes: HTMLMediaElement[] = []
  const pieces: AbortSignal[] = []
  const writes: unknown[] = []
  const troubles: unknown[] = []
  const cast = fakeCast()
  const { context, on } = fakeReceiver(cast)
  const { video, frame } = controlledVideo(
    alternative === 'stalled' ? 6000 : Number(alternative) || 60,
  )
  video.className = 'castMediaElement'
  const screen = document.createElement('div')
  screen.append(video)
  const timing = receiverTiming(
    video,
    document.createElement('span'),
    receiverRequests(silent, alternative, resolving, writes, troubles),
    () => performance.now() + 50_000,
  )
  const calls: ReturnType<typeof mediaCalls>[] = []
  let present = frame
  if (silent)
    installProbe(alternative, probes, (element) => {
      present = controlledVideo(Number(alternative) || 60, element).frame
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
  const { connectionMs, link } = await connectSender(
    cast,
    pieces,
    (request, signal) => {
      const after = sends(request)
      if (after !== undefined) setTimeout(() => firstByte(video, signal), after)
    },
  )
  return {
    screen,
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

test('direct resume separates the existing canplay report from motion and sound', async () => {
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
      firstFrame: 60,
      playing: 270,
      motion: null,
      audio: null,
    },
  ])
  frame(60)
  await advance(40)
  frame(60)
  expect(timing.copies[0]?.motion).toBeNull()
  await advance(40)
  frame(60.04)
  expect(timing.copies[0]).toMatchObject({ motion: 350, audio: null })
  await advance(10)
  timing.audio()
  expect(timing.copies[0]?.audio).toBe(360)
})

test('a silent conversion yields to a ready direct copy even across a sender reconnect', async () => {
  const { timing, video, on, cast, link, frame, pieces, probes, troubles } =
    await baseline(true)
  await advance(2250)
  expect(timing.copies).toHaveLength(1)
  cast.resume()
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
      firstFrame: 60,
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
  expect(timing.copies[1]).toMatchObject({ motion: 2560, audio: 2570 })
})

test('a queued conversion with matching audio gets its turn after eight silent seconds', async () => {
  const { pieces, timing, video, link } = await baseline(true, 'packed')
  await advance(8249)
  expect(pieces).toHaveLength(1)
  expect(pieces[0]?.aborted).toBe(false)
  await advance(100)
  expect(pieces[0]?.aborted).toBe(true)
  expect(pieces).toHaveLength(2)
  video.dispatchEvent(new Event('loadedmetadata'))
  video.dispatchEvent(new Event('canplay'))
  await advance(50)
  expect(timing.copies[1]).toMatchObject({ converted: true, playing: 8359 })
  expect(link.state().frame).toMatchObject({
    source: 2,
    position: 60_000,
    playing: true,
  })
})

test.each(['packed-foreign', 'packed-same', 'packed-unplayable', 'no_source'])(
  'a %s result keeps the full first conversion window',
  async (alternative) => {
    const { pieces } = await baseline(true, alternative)
    await advance(19_000)
    expect(pieces).toHaveLength(1)
    expect(pieces[0]?.aborted).toBe(false)
  },
)

test.each(['packed', 'packed-three'])(
  'a converter that takes 12 seconds for its first byte still plays (%s)',
  async (mode) => {
    const { pieces, timing, link } = await baseline(true, mode, () => 12_000)
    await advance(21_000)
    expect(pieces).toHaveLength(2)
    expect(pieces.map(({ aborted }) => aborted)).toEqual([true, false])
    expect(timing.copies).toMatchObject([
      { converted: true, open: 250, failedAfter: 8000 },
      { converted: true, open: 8300, playing: 20_310 },
    ])
    expect(link.state().frame).toMatchObject({ source: 2, playing: true })
  },
)

test.each([
  // The third copy follows one that failed, so it has 8 seconds (#4173).
  ['packed', 3, 28_300],
  ['packed-three', 4, 36_350],
])(
  'the copy that gave its turn plays when no other one does (%s)',
  async (mode, last, open) => {
    const { pieces, timing, link } = await baseline(true, mode, (request) =>
      request === 1 || request === last ? 12_000 : undefined,
    )
    await advance(open + 12_100)
    expect(pieces).toHaveLength(last)
    expect(timing.copies.at(-1)).toMatchObject({
      converted: true,
      open,
      playing: open + 12_010,
    })
    expect(link.state().frame).toMatchObject({ source: 1, playing: true })
  },
)

test('the last copy has its full deadline and is not asked for a third time', async () => {
  const { pieces, timing } = await baseline(true, 'packed')
  await advance(48_200)
  expect(pieces).toHaveLength(3)
  expect(pieces[2]?.aborted).toBe(false)
  await advance(60_000)
  expect(pieces).toHaveLength(3)
  expect(timing.copies.map(({ failedAfter }) => failedAfter)).toEqual([
    8000, 20_000, 20_000,
  ])
})

test('a stalled probe holds the hand-over, since the queued copy could not start', async () => {
  const slow = await baseline(true, 'packed-then-direct', () => 12_000)
  await advance(13_000)
  expect(slow.probes).toHaveLength(1)
  expect(slow.pieces).toHaveLength(1)
  expect(slow.timing.copies).toMatchObject([{ playing: 12_260 }])
})

test('a silent conversion beside a stalled probe leaves the queued copy next, as before', async () => {
  const { pieces, timing } = await baseline(true, 'packed-then-direct')
  await advance(19_900)
  expect(pieces).toHaveLength(1)
  expect(pieces[0]?.aborted).toBe(false)
  await advance(600)
  expect(pieces).toHaveLength(2)
  expect(timing.copies[0]).toMatchObject({ failedAfter: 20_000 })
})

test('a slow search for a third copy holds the hand-over until it ends', async () => {
  const { pieces } = await baseline(true, 'packed-slow-end')
  await advance(10_400)
  expect(pieces).toHaveLength(1)
  expect(pieces[0]?.aborted).toBe(false)
  await advance(200)
  expect(pieces[0]?.aborted).toBe(true)
  expect(pieces).toHaveLength(2)
})

test('a copy with no sound keeps its picture instead of the one that gave its turn', async () => {
  const { pieces, video, link } = await baseline(true, 'packed', (request) =>
    request === 2 ? 1000 : undefined,
  )
  await advance(9500)
  let bytes = 4096
  Object.defineProperties(video, {
    webkitAudioDecodedByteCount: { get: () => bytes },
    played: { value: { length: 1, start: () => 60, end: () => 65 } },
  })
  video.dispatchEvent(new Event('timeupdate'))
  bytes = 0
  video.dispatchEvent(new Event('timeupdate'))
  await advance(5000)
  expect(pieces).toHaveLength(2)
  expect(link.state().frame).toMatchObject({ source: 2, playing: true })
})

test('a conversion that failed is not asked for again, and the next one has 8 seconds', async () => {
  const { pieces, timing } = await baseline(true, 'packed-foreign')
  await advance(60_000)
  expect(pieces).toHaveLength(2)
  expect(timing.copies.map(({ failedAfter }) => failedAfter)).toEqual([
    20_000, 8000,
  ])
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
  expect(pieces[0]?.aborted).toBe(false)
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
      firstFrame: delay,
      playing: 2460 + delay,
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

function browserStage(delay: number) {
  const resolving: AbortSignal[] = []
  const probes: HTMLMediaElement[] = []
  const { video } = controlledVideo()
  const screen = document.createElement('div')
  screen.append(video)
  const timing = receiverTiming(
    video,
    document.createElement('span'),
    receiverRequests(true, 'direct', resolving, [], []),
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
  const step = tv.receive({
    type: 'title',
    film: 'tt9000101',
    chooser: 'bruno',
    controller: 'bb',
  })
  if (step.act) stage.act(step.act)
  return { resolving, probes, timing, screen, stage, keys }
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

test('Cast reports the missing first byte after metadata and one silent request', async () => {
  const { pieces, troubles } = await baseline(true, 'stalled')
  await advance(21000)
  expect(pieces).toHaveLength(1)
  expect(troubles).toContainEqual({
    trouble: 'first_byte',
    reason: 'no_answer',
  })
})
