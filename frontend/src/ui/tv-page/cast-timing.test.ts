// @vitest-environment happy-dom
// Controlled Cast baseline (#4485). The only shared clock is the fixture's.
// The sender and receiver each measure from a local origin.
import { afterEach, beforeEach, expect, test, vi } from 'vite-plus/test'
import { fakeCast, fakeReceiver } from '../../../test/fake-cast'
import { receiverTiming } from '../../../test/cast-timing'
import { castLink } from '../cast-link'
import { convertedFilm } from './converted-film'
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

function controlledVideo() {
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
    fire('canplay', 60)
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

function receiverRequests(silent: boolean): typeof fetch {
  let copies = 0
  return async (url) => {
    switch (url) {
      case '/api/tv/receber':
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
      case '/api/tv/posicao':
        return Response.json({ position: 60_000, revisions: [1] })
      case '/api/tv/conversao':
        await wait(50)
        return Response.json({
          download: 'private',
          duration: 900,
          url: 'https://converter.example/{audio}/{quality}.{format}',
          audio: [{ track: 'eng1', language: 'eng' }],
        })
      case '/api/tv/resolver':
        await wait(200)
        copies++
        if (copies > 2) return new Response(null, { status: 404 })
        return Response.json({
          url: 'https://private.example/direct.mp4',
          next: copies,
          ...(silent && copies === 1 && { download: 'private', remux: true }),
          sourceDetails: [1, 2].map((next) => ({
            next,
            resolution: 1080,
            codec: 'H.264',
            release: 'Private.AAC',
          })),
        })
      default:
        return Response.json({ subtitles: [] })
    }
  }
}

async function connectSender(cast: ReturnType<typeof fakeCast>) {
  vi.stubGlobal('fetch', async (url: string, options: RequestInit) => {
    if (url === '/api/tv/transmissao') return Response.json({ code: 'private' })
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

async function baseline(silent = false) {
  if (silent) silentConverter()
  const cast = fakeCast()
  const { context, on } = fakeReceiver(cast)
  const { video, frame } = controlledVideo()
  const timing = receiverTiming(
    video,
    document.createElement('span'),
    receiverRequests(silent),
    () => performance.now() + 50_000,
  )
  castTv({
    context,
    film: async () => convertedFilm,
    player: timing.player,
    request: timing.request,
    show: { casting: () => undefined, stage: () => undefined },
    dress: () => undefined,
  })
  const { connectionMs, link } = await connectSender(cast)
  return { connectionMs, timing, video, frame, on, link, cast }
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

test('a silent conversion costs twenty seconds even across a sender reconnect', async () => {
  const { timing, video, on, cast, link, frame } = await baseline(true)
  await advance(8000)
  expect(timing.copies).toHaveLength(1)
  cast.resume()
  link.control(link.state().tvs![0]!.id)
  on.event('senderconnected')
  await advance(12520)
  expect(video.currentTime).toBe(60)
  expect(link.state().frame).toMatchObject({ playing: true, position: 60_000 })
  expect(timing.requests).toEqual([
    { stage: 'receber', at: 0, ms: 0 },
    { stage: 'posicao', at: 0, ms: 0 },
    { stage: 'resolver', at: 0, ms: 200 },
    { stage: 'conversao', at: 200, ms: 50 },
    { stage: 'resolver', at: 20250, ms: 200 },
  ])
  expect(timing.copies).toEqual([
    {
      converted: true,
      open: 250,
      failedAfter: 20000,
      motion: null,
      audio: null,
    },
    {
      converted: false,
      open: 20450,
      metadata: 20480,
      seeking: 20480,
      seeked: 20500,
      canplay: 20510,
      firstFrame: 60,
      playing: 20520,
      motion: null,
      audio: null,
    },
  ])
  frame(60)
  await advance(40)
  frame(60.04)
  await advance(10)
  timing.audio()
  expect(timing.copies[1]).toMatchObject({ motion: 20560, audio: 20570 })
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
