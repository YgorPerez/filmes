// @vitest-environment happy-dom
// Controlled Cast baseline (#4485). The only shared clock is the fixture's.
// The sender and receiver each measure from a local origin.
import { afterEach, beforeEach, expect, test, vi } from 'vite-plus/test'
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

function controlledVideo(canplay = 60) {
  const video = document.createElement('video')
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

function listedCopies(alternative: string) {
  const audio = (next: number) =>
    alternative === 'direct'
      ? undefined
      : [next === 2 && alternative.startsWith('foreign') ? 'fr' : 'en']
  return (alternative === 'foreign-then-direct' ? [1, 2, 3] : [1, 2]).map(
    (next) => ({
      next,
      resolution: next === 2 && alternative === 'lower' ? 720 : 1080,
      ambiguousAudio: (next === 2 && alternative === 'ambiguous') || undefined,
      fileId: alternative === 'same-file' ? 'a'.repeat(64) : undefined,
      codec: 'H.264',
      audio: audio(next),
      camera: (next === 2 && alternative === 'camera') || undefined,
      release: 'Private.AAC',
    }),
  )
}

function grant() {
  return Response.json({
    household: 'home',
    playback: true,
    profiles: [
      {
        person: 'bruno',
        playbackProfile: {
          preferredAudioLanguage: 'original',
          fallbackAudioLanguage: 'en',
          maxResolution: 1080,
          subtitleLanguage: 'pt-BR',
          subtitleFallbacks: [],
        },
      },
    ],
  })
}

function receiverRequests(
  silent: boolean,
  alternative: string,
  resolving: AbortSignal[],
  writes: unknown[],
  troubles: unknown[],
): typeof fetch {
  let copies = 0
  async function resolve(signal: AbortSignal) {
    resolving.push(signal)
    await wait(200)
    copies++
    if (copies === 2 && alternative === 'network') throw new TypeError()
    if (copies > listedCopies(alternative).length)
      return new Response(null, { status: 404 })
    return Response.json({
      url: 'https://private.example/direct.mp4',
      next: copies,
      ...(silent && copies === 1 && { download: 'private', remux: true }),
      sourceDetails: listedCopies(alternative),
    })
  }
  function position(body: RequestInit['body']) {
    if (typeof body !== 'string') throw new Error('Expected a JSON request')
    if (body.includes('"position"')) writes.push(body)
    return Response.json({ position: 60_000, revisions: [1] })
  }
  return async (url, options) => {
    switch (url) {
      case '/api/tv/desfecho': {
        const report = JSON.parse(options?.body as string) as {
          trouble?: string
        }
        if (report.trouble) troubles.push(report)
        return Response.json({})
      }
      case '/api/tv/receber':
        return grant()
      case '/api/tv/posicao':
        return position(options?.body)
      case '/api/tv/conversao':
        await wait(50)
        return Response.json({
          download: 'private',
          duration: 900,
          url: 'https://converter.example/{audio}/{quality}.{format}',
          audio: [{ track: 'eng1', language: 'eng' }],
        })
      case '/api/tv/resolver':
        return resolve(options!.signal!)
      default:
        return Response.json({ subtitles: [] })
    }
  }
}

async function connectSender(
  cast: ReturnType<typeof fakeCast>,
  pieces: AbortSignal[],
) {
  vi.stubGlobal('fetch', async (url: string, options: RequestInit) => {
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
  link.send({ type: 'title', film: 'tt9000101' })
  await advance(0)
  return { connectionMs, link }
}

function installProbe(alternative: string, probes: HTMLMediaElement[]) {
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
    if (alternative === 'clamped')
      Object.defineProperty(this, 'currentTime', {
        get: () => 2,
        set: () => {
          /* This device ignores the requested seek. */
        },
      })
    Object.defineProperty(this, 'duration', { value: 900 })
    Object.defineProperty(this, 'videoWidth', { value: 1280 })
    setTimeout(() => this.dispatchEvent(new Event('loadedmetadata')), 30)
    setTimeout(() => this.dispatchEvent(new Event('canplay')), 60)
  })
}

async function baseline(silent = false, alternative = 'direct') {
  const resolving: AbortSignal[] = []
  const probes: HTMLMediaElement[] = []
  const pieces: AbortSignal[] = []
  const writes: unknown[] = []
  const troubles: unknown[] = []
  if (silent) installProbe(alternative, probes)
  const cast = fakeCast()
  const { context, on } = fakeReceiver(cast)
  const { video, frame } = controlledVideo(
    alternative === 'stalled' ? 6000 : 60,
  )
  const timing = receiverTiming(
    video,
    document.createElement('span'),
    receiverRequests(silent, alternative, resolving, writes, troubles),
    () => performance.now() + 50_000,
  )
  castTv({
    readMessages,
    context,
    film: async () => convertedFilm,
    player: timing.player,
    request: timing.request,
    show: { casting: () => undefined, stage: () => undefined },
    dress: () => undefined,
  })
  const { connectionMs, link } = await connectSender(cast, pieces)
  return {
    resolving,
    troubles,
    probes,
    pieces,
    writes,
    connectionMs,
    timing,
    video,
    frame,
    on,
    link,
    cast,
  }
}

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
  const { timing, video, on, cast, link, frame, pieces, probes } =
    await baseline(true)
  await advance(2250)
  expect(timing.copies).toHaveLength(1)
  cast.resume()
  link.control(link.state().tvs![0]!.id)
  on.event('senderconnected')
  await advance(330)
  expect(pieces[0]?.aborted).toBe(true)
  expect(probes[0]?.currentTime).toBe(60)
  expect(video.currentTime).toBe(60)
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
      open: 2510,
      metadata: 2540,
      seeking: 2540,
      seeked: 2560,
      canplay: 2570,
      firstFrame: 60,
      playing: 2580,
      motion: null,
      audio: null,
    },
  ])
  frame(60)
  await advance(40)
  frame(60.04)
  await advance(10)
  timing.audio()
  expect(timing.copies[1]).toMatchObject({ motion: 2620, audio: 2630 })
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

test.each(['foreign', 'ambiguous', 'lower', 'same-file'])(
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

test('a stalled probe releases its connection while the converter keeps trying', async () => {
  const { timing, probes, pieces, link } = await baseline(true, 'stalled')
  await advance(8000)
  expect(probes[0]?.hasAttribute('src')).toBe(false)
  expect(pieces[0]?.aborted).toBe(false)
  await advance(19_000)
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
