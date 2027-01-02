// @vitest-environment happy-dom
import { readFileSync } from 'node:fs'
import {
  beforeAll,
  beforeEach,
  expect,
  onTestFinished,
  test,
  vi,
} from 'vite-plus/test'
import {
  BufferTarget,
  EncodedAudioPacketSource,
  EncodedPacket,
  EncodedVideoPacketSource,
  MkvOutputFormat,
  Output,
} from 'mediabunny'
import {
  conversionAttempt,
  converterWorked,
  converterRests,
  type Conversion,
} from '@filmes/finder/converted-file'
import type { EmbeddedFile, Lost } from './embedded-file'
import type { FileStart } from './file-start'
import { startFile } from './file-start'
import { listTracks, openTracks, type Left } from './open-file'

// Who reads a file whose host may not let the page (#3619): the page itself
// first, and the Finder's own path only for what the host refuses it.

const FILE = 'https://vod.example/film.mkv'
const PROXY = '/api/video/token'
const own = new URL(PROXY, location.href).href

/** Two seconds of VP8 with English and German E-AC-3. */
async function film() {
  const target = new BufferTarget()
  const output = new Output({ format: new MkvOutputFormat(), target })
  const picture = new EncodedVideoPacketSource('vp8')
  output.addVideoTrack(picture)
  const sounds = ['eng', 'deu'].map((languageCode) => {
    const sound = new EncodedAudioPacketSource('eac3')
    output.addAudioTrack(sound, { languageCode })
    return sound
  })
  await output.start()
  for (let at = 0; at < 2; at++) {
    const packet = new EncodedPacket(new Uint8Array(64), 'key', at, 1)
    await picture.add(packet, {
      decoderConfig: { codec: 'vp8', codedWidth: 64, codedHeight: 64 },
    })
    for (const sound of sounds)
      await sound.add(packet, {
        decoderConfig: {
          codec: 'ec-3',
          numberOfChannels: 6,
          sampleRate: 48000,
        },
      })
  }
  await output.finalize()
  return new Uint8Array(target.buffer!)
}

let clip: Uint8Array<ArrayBuffer>
beforeAll(async () => {
  clip = await film()
})

/** The clip by the range asked for. */
function ranged(init?: RequestInit, bytes = clip) {
  const asked = new Headers(init?.headers).get('range') ?? ''
  const [, from, to] = /^bytes=(\d+)-(\d*)$/.exec(asked)!
  const end = to ? Math.min(Number(to), bytes.length - 1) : bytes.length - 1
  return new Response(bytes.slice(Number(from), end + 1), {
    status: 206,
    headers: { 'content-range': `bytes ${from}-${end}/${bytes.length}` },
  })
}

type Host = (init?: RequestInit) => Response
let asked: string[]
/** What the file's host and the Finder answer the page. */
function hosts(host: Host, finder: Host = ranged) {
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    asked.push(url)
    return url === own ? finder(init) : host(init)
  })
}
const cors: Host = () => {
  throw new TypeError('Failed to fetch')
}

beforeEach(() => {
  asked = []
  vi.stubGlobal('MediaSource', {
    isTypeSupported: (type: string) => !type.includes('ec-3'),
  })
  return () => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
    converterWorked()
  }
})

test('the page reads the file from its host while the host lets it', async () => {
  hosts(ranged)
  const file = await openTracks(FILE, { proxy: PROXY })
  expect(file?.reader).toBe('page')
  expect(new Set(asked)).toEqual(new Set([FILE]))
  file?.dispose()
})

test.each<[string, Host]>([
  ['no CORS', cors],
  ['a refusal', () => new Response(null, { status: 403 })],
])(
  'a host that gives the page %s is asked once, and the Finder gives the file',
  async (_, host) => {
    hosts(host)
    const file = await openTracks(FILE, { proxy: PROXY })
    expect(file).toMatchObject({
      reader: 'proxy',
      tracks: [
        { language: 'eng', codec: 'E-AC-3', converts: true },
        { language: 'deu', codec: 'E-AC-3', converts: true },
      ],
    })
    expect(asked[0]).toBe(FILE)
    expect(asked.slice(1).every((url) => url === own)).toBe(true)
    file?.dispose()
    const listed = await listTracks(FILE, { proxy: PROXY })
    expect(listed?.reader).toBe('proxy')
    listed?.dispose()
  },
)

test('a file the page read and cannot play, or that is gone, is not asked of the Finder', async () => {
  for (const host of [
    () => new Response('not a film', { status: 200 }),
    () => new Response(null, { status: 404 }),
  ]) {
    hosts(host)
    expect(await openTracks(FILE, { proxy: PROXY })).toBeUndefined()
  }
  expect(asked).not.toContain(own)
})

test('with neither the host nor the Finder, nobody reads it', async () => {
  hosts(cors, () => new Response(null, { status: 502 }))
  expect(await openTracks(FILE, { proxy: PROXY })).toBeUndefined()
  hosts(cors)
  asked.length = 0
  expect(await openTracks(FILE)).toBeUndefined()
  expect(asked).not.toContain(own)
})

test.each<[object, Host]>([
  [
    { origin: 'refused', status: 409 },
    () => new Response(null, { status: 409 }),
  ],
  [{ origin: 'unreachable' }, cors],
  [{ origin: 'format' }, () => new Response('not a film', { status: 200 })],
])(
  'the steps of a play say why the Finder gave no file: %o',
  async (why, finder) => {
    stopClock()
    hosts(cors, finder)
    const steps: object[] = []
    const from: ReturnType<FileStart> = {
      time: 0,
      languages: ['de'],
      note: (step) => void steps.push(step),
    }
    const video = document.createElement('video')
    startFile(video, FILE, () => from, { proxy: PROXY })
    await soon(() => expect(steps).toHaveLength(1))
    expect(steps).toEqual([
      { step: 'link', reason: 'unread', format: 'proxy', ...why },
    ])
  },
)

test('the steps of a play say that the Finder read it', async () => {
  hosts(cors)
  const steps: object[] = []
  const from: ReturnType<FileStart> = {
    time: 0,
    languages: ['de'],
    note: (step) => void steps.push(step),
  }
  startFile(document.createElement('video'), FILE, () => from, { proxy: PROXY })
  await vi.waitFor(() => expect(steps.length).toBeGreaterThan(1))
  expect(steps).toEqual([
    { step: 'link', reason: 'read', format: 'proxy' },
    // No Media Source here to play it with.
    expect.objectContaining({
      step: 'conversion',
      reason: 'failed',
      format: 'proxy',
    }),
  ])
})

// A Real-Debrid link (#3620): its converter first, and the Finder's own path
// only once that gave nothing.

const LINK = 'https://cdn.example/d/film.mkv'
const PIECES = 'https://converter.example/film/{audio}.{format}'

/** Real-Debrid's converter: what `ask` and each piece answer. */
function converter(ask = true) {
  const about = {
    download: 'D' + Math.random(),
    url: PIECES,
    duration: 7200,
    video: 'h264',
    audio: [
      { track: 'eng1', language: 'en', codec: 'eac3' },
      { track: 'ger1', language: 'de', codec: 'eac3' },
    ],
  }
  const given = async () => {
    asked.push('converter')
    return ask ? about : undefined
  }
  return {
    download: about.download,
    oneLanguage: false,
    about: given,
    ask: given,
    leave: () => undefined,
  } satisfies Conversion
}

/** The link's host refuses the page, and so does each piece. */
const refusing: Host = () => new Response(null, { status: 503 })
function linkHosts(finder: Host = ranged, link: Host = cors) {
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    asked.push(url)
    if (url === own) return finder(init)
    return url.startsWith('https://converter.example')
      ? refusing(init)
      : link(init)
  })
}

/** Stops the clock, for `soon` to run it. */
const stopClock = () =>
  vi.useFakeTimers({
    toFake: ['setTimeout', 'clearTimeout', 'Date', 'performance'],
  })

/** Waits for what `check` expects, on a clock that runs ahead: however long the
 * page leaves between its tries, nobody waits for it here. */
const soon = (check: () => void) =>
  vi.waitFor(async () => {
    await vi.advanceTimersByTimeAsync(1000)
    check()
  }, 5000)

/** Media Source as far as a play needs it to ask for film. */
function mediaSource() {
  stopClock()
  let bufferedEnd = 0
  class Buffer extends EventTarget {
    updating = false
    timestampOffset = 0
    buffered = {
      get length() {
        return bufferedEnd > 0 ? 1 : 0
      },
      start: () => 0,
      end: () => bufferedEnd,
    }
    appendBuffer() {
      bufferedEnd = 20
      queueMicrotask(() => this.dispatchEvent(new Event('updateend')))
    }
    remove() {
      queueMicrotask(() => this.dispatchEvent(new Event('updateend')))
    }
  }
  class Media extends EventTarget {
    static isTypeSupported = (type: string) => !type.includes('ec-3')
    readyState = 'open'
    duration = 0
    endOfStream() {}
    addSourceBuffer = () => new Buffer()
  }
  vi.stubGlobal('MediaSource', Media)
  vi.spyOn(URL, 'createObjectURL').mockImplementation((media) => {
    queueMicrotask(() =>
      (media as unknown as Media).dispatchEvent(new Event('sourceopen')),
    )
    return 'blob:film'
  })
}

/** Starts German, and gives why it stopped. */
const startsGerman = (file: EmbeddedFile, lost: Lost = () => undefined) =>
  file.start(document.createElement('video'), 2, 0, lost)

const motor = 'http://127.0.0.1:11471/'
const relay = motor + 'proxy/stream?d=' + encodeURIComponent(LINK)

function localReader(
  read: (init?: RequestInit) => Response | Promise<Response> = originalClip(),
  ready = true,
  original: (init?: RequestInit) => Response | Promise<Response> = cors,
) {
  localStorage.setItem('finder-motor', '1')
  onTestFinished(() => localStorage.removeItem('finder-motor'))
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    asked.push(url)
    if (url === LINK) return original(init)
    if (url === motor + 'filmes')
      return Response.json({ service: 'filmes-motor', ready })
    if (url === relay) return read(init)
    if (url === own) return originalClip()(init)
    return refusing()
  })
}

test('after conversion fails the known Motor relays the selected track', async () => {
  mediaSource()
  localReader()
  const video = document.createElement('video')
  const steps: object[] = []
  startFile(
    video,
    LINK,
    () => ({
      time: 1,
      languages: ['de'],
      note: (step) => void steps.push(step),
    }),
    { converted: converter(), proxy: PROXY },
  )
  await soon(() =>
    expect(steps).toContainEqual({
      step: 'link',
      reason: 'read',
      format: 'motor',
    }),
  )
  const piece = asked.findIndex((url) => url.includes('ger1'))
  expect(piece).toBeGreaterThan(0)
  expect(piece).toBeLessThan(asked.indexOf(motor + 'filmes'))
  expect(asked.indexOf(relay)).toBeGreaterThan(asked.indexOf(motor + 'filmes'))
  expect(asked).not.toContain(own)
  expect(video.dataset.audioTrack).toBe('2')
  expect(JSON.stringify(steps)).not.toContain('https')
})

test('without converter metadata a reachable Motor still reads the original', async () => {
  localReader()
  const file = await openTracks(LINK, {
    converted: converter(false),
    proxy: PROXY,
  })
  expect(file?.reader).toBe('motor')
  expect(asked).not.toContain(own)
  file?.dispose()
})

test('a restricted relay stops the player without trying the proxy or the native link', async () => {
  mediaSource()
  localReader(() => new Response(null, { status: 451 }))
  const video = document.createElement('video')
  const failed = vi.fn<() => void>()
  video.addEventListener('error', failed)
  const converted = { ...converter(), failures: conversionAttempt()() }
  startFile(video, LINK, () => ({ time: 1, languages: ['de'] }), {
    converted,
    proxy: PROXY,
  })
  await soon(() => expect(asked).toContain(relay))
  expect(asked).not.toContain(own)
  expect(failed).toHaveBeenCalled()
  expect(video.getAttribute('src')).not.toBe(LINK)
  const count = asked.length
  await expect(
    openTracks(LINK, { converted, proxy: PROXY }),
  ).rejects.toMatchObject({
    converter: { status: 451 },
  })
  expect(asked).toHaveLength(count)
})

test.each([401, 403, 451])(
  'metadata refusal %i prevents any original, Motor or proxy read',
  async (status) => {
    localReader()
    const converted = converter(false)
    const failures = conversionAttempt()()
    const ask = async () => {
      failures.missing(converted.download, status)
      return undefined
    }
    const video = document.createElement('video')
    const failed = vi.fn<() => void>()
    video.addEventListener('error', failed)
    startFile(video, LINK, () => ({ time: 1, languages: ['de'] }), {
      converted: { ...converted, ask, failures },
      proxy: PROXY,
    })
    await vi.waitFor(() => expect(failed).toHaveBeenCalled())
    expect(asked).toEqual([])
    expect(video.hasAttribute('src')).toBe(false)
  },
)

test('a Motor returning the wrong language in the selected slot leaves the permitted proxy available', async () => {
  mediaSource()
  const reversed = new Uint8Array(readFileSync('e2e/audio-tracks-reversed.mkv'))
  localReader((init) => ranged(init, reversed))
  const file = await listTracks(LINK, { converted: converter(), proxy: PROXY })
  const playback = await startsGerman(file!)
  await soon(() => expect(asked).toContain(relay))
  expect(file?.reader).toBe('proxy')
  expect(file?.tracks[1]?.language).toBe('ger')
  playback.stop()
  file?.dispose()
})

test('a Motor that is not ready receives no link and leaves the authorized proxy available', async () => {
  localReader(originalClip(), false)
  const file = await openTracks(LINK, {
    converted: converter(false),
    proxy: PROXY,
  })
  expect(file?.reader).toBe('proxy')
  expect(asked.slice(0, 4)).toEqual(['converter', LINK, motor + 'filmes', own])
  expect(asked).not.toContain(relay)
  file?.dispose()
})

test.each(['cancel', 'timeout'])(
  'a Motor read releases its range on %s',
  async (end) => {
    const left = new AbortController()
    const deadline = new AbortController()
    vi.spyOn(AbortSignal, 'timeout').mockReturnValue(deadline.signal)
    const reading = Promise.withResolvers<AbortSignal>()
    localReader((init) => {
      reading.resolve(init!.signal!)
      return new Promise<Response>((_, reject) => {
        init!.signal!.addEventListener('abort', () =>
          reject(new DOMException('Aborted', 'AbortError')),
        )
      })
    })
    const opening = openTracks(LINK, {
      converted: converter(false),
      proxy: PROXY,
      signal: left.signal,
    })
    const range = await reading.promise
    if (end === 'cancel') left.abort()
    else deadline.abort()
    const file = await opening
    expect(range.aborted).toBe(true)
    expect(file?.reader).toBe(end === 'cancel' ? undefined : 'proxy')
    expect(asked.includes(own)).toBe(end === 'timeout')
    file?.dispose()
  },
)

test('switching tracks through the Motor seeks the new stream to the fractional playhead', async () => {
  mediaSource()
  localReader()
  const video = document.createElement('video')
  const file = await listTracks(LINK, { converted: converter() })
  // Happy DOM omits the media readiness constants.
  class ReadyMedia extends HTMLMediaElement {
    static override readonly HAVE_FUTURE_DATA = 3 as const
  }
  vi.stubGlobal('HTMLMediaElement', ReadyMedia)
  const switching = file!.play(video, 2, 1.25)
  await vi.advanceTimersByTimeAsync(0)
  await soon(() => expect(file?.reader).toBe('motor'))
  Object.defineProperties(video, {
    readyState: { value: HTMLMediaElement.HAVE_FUTURE_DATA },
    buffered: { value: { length: 1, start: () => 0, end: () => 2 } },
  })
  await soon(() => {
    video.dispatchEvent(new Event('loadedmetadata'))
    expect(video.currentTime).toBe(1.25)
  })
  const playback = await switching
  expect(file?.tracks[1]?.language).toBe('ger')
  playback.stop()
  file?.dispose()
})

test('a restricted proxy never falls back to the native host', async () => {
  mediaSource()
  hosts(cors, () => new Response(null, { status: 451 }))
  const failed = vi.fn<() => void>()
  const video = document.createElement('video')
  video.addEventListener('error', failed)
  startFile(video, FILE, () => ({ time: 0, languages: ['en'] }), {
    proxy: PROXY,
  })
  await soon(() => expect(asked).toContain(own))
  expect(asked).toEqual([FILE, own])
  expect(video.hasAttribute('src')).toBe(false)
  expect(failed).toHaveBeenCalled()
})

test('a Real-Debrid link whose converter answers is not asked of the Finder', async () => {
  mediaSource()
  linkHosts()
  const file = await openTracks(LINK, { converted: converter(), proxy: PROXY })
  expect(file?.reader).toBe('converter')
  expect(asked).toEqual(['converter'])
  file?.dispose()
})

test('a converter that has no answer leaves the link to the Finder', async () => {
  linkHosts()
  const others = { converted: converter(false), proxy: PROXY }
  const file = await openTracks(LINK, others)
  expect(file?.reader).toBe('proxy')
  expect(asked.slice(0, 2)).toEqual(['converter', LINK])
  file?.dispose()
  const without = await openTracks(LINK, { converted: converter(false) })
  expect(without).toBeUndefined()
})

test('a converter that gives no film leaves the same track to the Finder, and she hears nothing', async () => {
  mediaSource()
  linkHosts()
  const moved = vi.fn<(left: Left) => void>()
  const file = await openTracks(LINK, {
    converted: converter(),
    proxy: PROXY,
    moved,
  })
  const lost = vi.fn<Lost>()
  await startsGerman(file!, lost)
  await soon(() => expect(file!.reader).toBe('proxy'))
  expect(moved).toHaveBeenCalledExactlyOnceWith({
    reader: 'converter',
    reason: 'converter',
    said: { answer: 'unreachable', status: 503, stage: 'first_byte' },
  })
  expect(file!.tracks.map(({ id, language }) => [id, language])).toEqual([
    [1, 'eng'],
    [2, 'deu'],
  ])
  const first = (part: string) => asked.findIndex((url) => url.includes(part))
  expect(first('ger1')).toBeLessThan(first(own))
  expect(asked.filter((url) => url.includes('ger1'))).toHaveLength(1)
  file!.dispose()
})

test('with the Finder refusing too, the failure is the converter’s', async () => {
  mediaSource()
  linkHosts(() => new Response(null, { status: 409 }))
  const file = await openTracks(LINK, { converted: converter(), proxy: PROXY })
  const lost = vi.fn<Lost>()
  await startsGerman(file!, lost)
  await soon(() => expect(lost).toHaveBeenCalled())
  expect(lost).toHaveBeenCalledExactlyOnceWith('converter', {
    answer: 'unreachable',
    stage: 'first_byte',
    status: 503,
  })
  expect(file!.reader).toBe('converter')
  file!.dispose()
})

test('with the extension the page reads the link, then the converter, then the Finder', async () => {
  document.documentElement.dataset.finderExtension = '1.0.0'
  onTestFinished(() => {
    delete document.documentElement.dataset.finderExtension
  })
  linkHosts(ranged, ranged)
  const read = await openTracks(LINK, { converted: converter(), proxy: PROXY })
  expect(read?.reader).toBe('page')
  expect(asked).not.toContain('converter')
  expect(asked).not.toContain(own)
  read?.dispose()

  asked.length = 0
  linkHosts()
  const others = { converted: converter(false), proxy: PROXY }
  const file = await openTracks(LINK, others)
  expect(file?.reader).toBe('proxy')
  const [link, then] = asked.filter((url, at) => asked.indexOf(url) === at)
  expect([link, then]).toEqual(['https://cdn.example/d/f', 'converter'])
  file?.dispose()
})

function originalClip(): Host {
  const bytes = new Uint8Array(readFileSync('e2e/audio-tracks.mkv'))
  return (init) => ranged(init, bytes)
}

test('opening the audio list reads no original until the viewer chooses a track', async () => {
  mediaSource()
  linkHosts(ranged, originalClip())
  const file = await listTracks(LINK, { converted: converter(), proxy: PROXY })
  expect(asked).toEqual(['converter'])
  const playback = await startsGerman(file!)
  expect(file?.reader).toBe('page')
  playback.stop()
  file?.dispose()
})

test('a different language in the selected slot keeps the requested converter track', async () => {
  mediaSource()
  const reversed = new Uint8Array(readFileSync('e2e/audio-tracks-reversed.mkv'))
  linkHosts(ranged, (init) => ranged(init, reversed))
  const file = await listTracks(LINK, { converted: converter(), proxy: PROXY })
  const lost = vi.fn<Lost>()
  await startsGerman(file!, lost)
  await soon(() => expect(lost).toHaveBeenCalled())
  expect(asked.some((url) => url.includes('ger1'))).toBe(true)
  expect(asked).not.toContain(own)
  file?.dispose()
})

test('a supported first track leaves the original with the browser', async () => {
  mediaSource()
  linkHosts(ranged, originalClip())
  vi.spyOn(MediaSource, 'isTypeSupported').mockReturnValue(true)
  const video = document.createElement('video')
  startFile(video, LINK, () => ({ time: 1, languages: ['en'] }), {
    converted: converter(),
    proxy: PROXY,
  })
  await soon(() => expect(video.getAttribute('src')).toBe(LINK))
  expect(asked).toEqual(['converter'])
})

test('leaving during the original read cancels it without opening another reader', async () => {
  mediaSource()
  const reading = Promise.withResolvers<AbortSignal>()
  vi.stubGlobal('fetch', (url: string, init: RequestInit) => {
    asked.push(url)
    reading.resolve(init.signal!)
    return new Promise<Response>((_, reject) => {
      init.signal!.addEventListener('abort', () =>
        reject(new DOMException('Aborted', 'AbortError')),
      )
    })
  })
  const file = await listTracks(LINK, { converted: converter(), proxy: PROXY })
  const playing = startsGerman(file!)
  const signal = await reading.promise
  file!.dispose()
  await expect(playing).rejects.toMatchObject({ reason: 'connection' })
  expect(signal.aborted).toBe(true)
  expect(asked).toEqual(['converter', LINK])
})

test('a restricted original stops the file before the converter or proxy', async () => {
  mediaSource()
  linkHosts(ranged, () => new Response(null, { status: 451 }))
  const video = document.createElement('video')
  const failed = vi.fn<() => void>()
  video.addEventListener('error', failed)
  startFile(video, LINK, () => ({ time: 1, languages: ['de'] }), {
    converted: converter(),
    proxy: PROXY,
  })
  await soon(() => expect(failed).toHaveBeenCalled())
  expect(asked).toEqual(['converter', LINK])
  expect(video.hasAttribute('src')).toBe(false)
})

test('a converter restriction never opens the proxy or native fallback', async () => {
  mediaSource()
  vi.stubGlobal('fetch', async (url: string) => {
    asked.push(url)
    if (url === LINK) return cors()
    return new Response(null, { status: 451 })
  })
  const video = document.createElement('video')
  const failed = vi.fn<() => void>()
  video.addEventListener('error', failed)
  startFile(video, LINK, () => ({ time: 1, languages: ['de'] }), {
    converted: converter(),
    proxy: PROXY,
  })
  await soon(() => expect(failed).toHaveBeenCalled())
  expect(asked).not.toContain(own)
  expect(video.getAttribute('src')).not.toBe(LINK)
})

/** The clip with its English dubbed, and no language on its German. */
function unnamedClip(): Host {
  const clip = readFileSync('e2e/audio-tracks.mkv')
  for (const [from, to] of [
    ['eng', 'por'],
    ['ger', 'und'],
  ] as const) {
    const at = clip.indexOf('\x22\xb5\x9c\x83' + from, 0, 'latin1')
    expect(at).toBeGreaterThan(0)
    clip.write(to, at + 4, 'latin1')
  }
  return (init) => ranged(init, new Uint8Array(clip))
}

test('a track that says no language starts when the listing promised hers (#5556)', async () => {
  mediaSource()
  linkHosts(unnamedClip(), unnamedClip())
  const started = async (promised: string[]) => {
    const heard: (string | undefined)[] = []
    const video = document.createElement('video')
    const from = {
      time: 1,
      languages: ['en'],
      promised,
      plays: (language?: string) => void heard.push(language),
    }
    startFile(video, LINK, () => from, { proxy: PROXY })
    await soon(() => expect(heard).not.toEqual([]))
    return { heard: heard[0], track: video.dataset.audioTrack }
  }
  expect(await started(['pt-BR', 'en'])).toEqual({
    heard: 'und',
    track: '3',
  })
  expect(await started(['pt-BR'])).toMatchObject({ heard: 'por' })
})

test('a file without her first language starts in the next of hers, and not in its default (#6130)', async () => {
  mediaSource()
  linkHosts(ranged, originalClip())
  const heard: (string | undefined)[] = []
  startFile(document.createElement('video'), LINK, () => ({
    time: 1,
    languages: ['ko'],
    otherwise: ['ko', 'de'],
    plays: (language) => void heard.push(language),
  }))
  await soon(() => expect(heard).not.toEqual([]))
  expect(heard[0]).toBe('ger')
})

test.each([
  [['de', 'en'], 'eng'],
  [['de', 'ko'], 'ger'],
])(
  'with a guess of %j, the main voice goes first when the country speaks it: %s (#6130)',
  async (guessed, starts) => {
    mediaSource()
    linkHosts(ranged, originalClip())
    const heard: (string | undefined)[] = []
    startFile(document.createElement('video'), LINK, () => ({
      time: 1,
      languages: [],
      guessed,
      plays: (language) => void heard.push(language),
    }))
    await soon(() => expect(heard).not.toEqual([]))
    expect(heard[0]).toBe(starts)
  },
)

test('nothing of a file that gives its place plays (#6130)', async () => {
  mediaSource()
  linkHosts(ranged, originalClip())
  const video = document.createElement('video')
  const plays = vi.fn<() => void>()
  const read = vi.fn<() => boolean>(() => true)
  const converting = vi.fn<(on: boolean) => void>()
  startFile(video, LINK, () => ({
    time: 1,
    languages: ['ko'],
    read,
    plays,
    converting,
  }))
  await soon(() => expect(converting).toHaveBeenCalledWith(false))
  expect(read).toHaveBeenCalledOnce()
  expect(video.hasAttribute('src')).toBe(false)
  expect(plays).not.toHaveBeenCalled()
})

test('a readable original supplies the selected sound before any converted piece', async () => {
  mediaSource()
  linkHosts(ranged, originalClip())
  const steps: object[] = []
  const video = document.createElement('video')
  startFile(
    video,
    LINK,
    () => ({
      time: 1,
      languages: ['de'],
      note: (step) => void steps.push(step),
    }),
    { converted: converter(), proxy: PROXY },
  )
  await soon(() =>
    expect(steps).toContainEqual(
      expect.objectContaining({
        step: 'conversion',
        reason: 'started',
        format: 'device',
      }),
    ),
  )
  expect(video.dataset.audioTrack).toBe('2')
  expect(asked).toContain(LINK)
  expect(asked).not.toContain(own)
  expect(asked.some((url) => url.includes('converter.example'))).toBe(false)
})

test('the steps of a play say that the converter failed and the Finder read the link', async () => {
  mediaSource()
  linkHosts()
  const steps: object[] = []
  const from: ReturnType<FileStart> = {
    time: 0,
    languages: ['de'],
    note: (step) => void steps.push(step),
  }
  startFile(document.createElement('video'), LINK, () => from, {
    converted: converter(),
    proxy: PROXY,
  })
  await soon(() =>
    expect(steps).toContainEqual(
      expect.objectContaining({ step: 'link', format: 'proxy' }),
    ),
  )
  expect(asked.filter((url) => url === LINK)).toHaveLength(1)
  expect(steps.slice(0, 4)).toEqual([
    { step: 'link', reason: 'unread', format: 'device', origin: 'unreachable' },
    { step: 'conversion', reason: 'started', format: 'server' },
    {
      step: 'conversion',
      reason: 'failed/first_byte',
      format: 'server',
      origin: 'converter/unreachable',
      status: 503,
    },
    { step: 'link', reason: 'read', format: 'proxy' },
  ])
})

test('a link in one language whose sound the browser cannot play goes to the Finder while the converter rests', async () => {
  mediaSource()
  linkHosts()
  const steps: object[] = []
  const resting = {
    ...converter(),
    oneLanguage: true,
    ask: async () => undefined,
  }
  const from: ReturnType<FileStart> = {
    time: 0,
    languages: ['en'],
    note: (step) => void steps.push(step),
  }
  startFile(document.createElement('video'), LINK, () => from, {
    converted: resting,
    proxy: PROXY,
  })
  await soon(() =>
    expect(steps).toContainEqual({
      step: 'link',
      reason: 'read',
      format: 'proxy',
    }),
  )
})

test.each([
  ['device', ranged],
  ['proxy', cors],
] as const)(
  'the %s supplies original audio when the converter gives neither playback nor tracks',
  async (reader, host) => {
    mediaSource()
    linkHosts(ranged, host)
    const video = document.createElement('video')
    const plays = vi.fn<(language?: string) => void>()
    const start = vi
      .fn<EmbeddedFile['start']>()
      .mockResolvedValue({ stop: vi.fn<() => void>() })
    const from: ReturnType<FileStart> = {
      time: 1,
      languages: ['en'],
      plays,
      read(file) {
        // Exercise real track discovery up to the browser's codec boundary.
        vi.spyOn(file as EmbeddedFile, 'start').mockImplementation(start)
        return false
      },
    }
    startFile(video, LINK, () => from, {
      converted: { ...converter(false), oneLanguage: true },
      proxy: PROXY,
    })
    await soon(() => expect(plays).toHaveBeenCalledWith('eng'))
    expect(start).toHaveBeenCalledExactlyOnceWith(
      video,
      1,
      1,
      expect.any(Function),
    )
    expect(asked.includes(own)).toBe(reader === 'proxy')
  },
)

test.each([503, 451])(
  'a proxy answering %i during the track check ends recovery without another attempt',
  async (status) => {
    mediaSource()
    linkHosts(() => new Response(null, { status }))
    const video = document.createElement('video')
    const note = vi.fn<NonNullable<ReturnType<FileStart>['note']>>()
    startFile(video, LINK, () => ({ time: 1, languages: ['en'], note }), {
      converted: { ...converter(false), oneLanguage: true },
      proxy: PROXY,
    })
    await soon(() =>
      expect(note).toHaveBeenCalledWith(expect.objectContaining({ status })),
    )
    expect(asked).toEqual(['converter', 'converter', LINK, own])
    expect(video.getAttribute('src')).toBe(status === 451 ? null : LINK)
  },
)

/** A minimal MP4 box: 4-byte big-endian size followed by 4-byte ASCII type. */
function mp4Box(name: string, payload = 0) {
  const bytes = new Uint8Array(8 + payload)
  new DataView(bytes.buffer).setUint32(0, bytes.length)
  for (let i = 0; i < 4; i++) bytes[4 + i] = name.charCodeAt(i)
  return bytes
}

function hangingFetch() {
  vi.stubGlobal(
    'fetch',
    (_url: string, init?: RequestInit) =>
      new Promise<Response>((_, reject) => {
        init?.signal?.addEventListener(
          'abort',
          () => reject(new DOMException('Aborted', 'AbortError')),
          { once: true },
        )
      }),
  )
}

test('the converter gets 15 seconds for the first fragment before timing out as silent', async () => {
  mediaSource()
  hangingFetch()
  const file = await openTracks(LINK, { converted: converter() })
  const lost = vi.fn<Lost>()
  await startsGerman(file!, lost)
  await vi.advanceTimersByTimeAsync(14_000)
  expect(lost).not.toHaveBeenCalled()
  await vi.advanceTimersByTimeAsync(1_000)
  expect(lost).toHaveBeenCalledExactlyOnceWith('converter', {
    answer: 'silent',
    stage: 'first_byte',
  })
  file!.dispose()
})

/** The converter's pieces never answer, or only with `first`; the Finder's own
 * path answers as `finder`. `live` counts the pieces still open. */
function muteConverter(
  finder: Host | ((init?: RequestInit) => Promise<Response>),
  first?: Uint8Array<ArrayBuffer>,
) {
  const pieces = { asked: 0, live: 0, liveAtFinder: undefined as unknown }
  vi.stubGlobal('fetch', (url: string, init?: RequestInit) => {
    if (url === own) {
      pieces.liveAtFinder ??= pieces.live
      return Promise.resolve(finder(init))
    }
    if (url === LINK) return Promise.reject(new TypeError('Failed to fetch'))
    pieces.asked++
    pieces.live++
    const over = new Promise<never>((_, reject) =>
      init!.signal!.addEventListener(
        'abort',
        () => {
          pieces.live--
          reject(new DOMException('Aborted', 'AbortError'))
        },
        { once: true },
      ),
    )
    if (!first) return over
    return Promise.resolve(
      new Response(
        new ReadableStream({
          start(controller) {
            controller.enqueue(first)
            over.catch((error: unknown) => controller.error(error))
          },
        }),
      ),
    )
  })
  return pieces
}

const early = (converted: Conversion, moved: (left: Left) => void) =>
  openTracks(LINK, { converted, proxy: PROXY, preferOriginal: true, moved })

test.each([4521, 5862])(
  'the silent converter and a proxy taking %i ms have separate clocks (#162)',
  async (proxyMs) => {
    mediaSource()
    let first = true
    muteConverter(async (init) => {
      if (first) {
        first = false
        await new Promise((resolve) => setTimeout(resolve, proxyMs))
      }
      return ranged(init)
    })
    const started = Promise.withResolvers<void>()
    const moved = Promise.withResolvers<void>()
    const steps: object[] = []
    const from: ReturnType<FileStart> = {
      time: 0,
      languages: ['de'],
      note: (step) => {
        steps.push(step)
        if (step.reason === 'started') started.resolve()
        if (step.reason === 'failed/first_byte') moved.resolve()
      },
    }
    startFile(document.createElement('video'), LINK, () => from, {
      converted: converter(),
      proxy: PROXY,
    })
    await started.promise
    await vi.advanceTimersByTimeAsync(7000 + proxyMs - 1)
    expect(steps).not.toContainEqual(
      expect.objectContaining({ reason: 'failed/first_byte' }),
    )
    await vi.advanceTimersByTimeAsync(1)
    await moved.promise
    expect(steps).toContainEqual({
      step: 'conversion',
      reason: 'failed/first_byte',
      origin: 'converter/silent',
      format: 'server',
      converterMs: 7000,
      proxyMs,
    })
  },
)

test('a converter that says nothing for 7 seconds gives way to the Finder, and never reads beside it', async () => {
  mediaSource()
  const pieces = muteConverter(ranged)
  const moved = vi.fn<(left: Left) => void>()
  const failures = conversionAttempt()()
  const told = vi.fn<(gave: boolean) => void>()
  const converted = { ...converter(), failures }
  failures.heard(converted.download, told)
  const file = (await early(converted, moved))!
  const play = await startsGerman(file)
  await vi.advanceTimersByTimeAsync(6900)
  expect(file.reader).toBe('converter')
  expect(pieces.liveAtFinder).toBeUndefined()
  await vi.advanceTimersByTimeAsync(100)
  // This browser has no encoder for the clip's sound, so the film does not stay
  // with the Finder here: the first change is what counts.
  await vi.waitFor(() => expect(moved).toHaveBeenCalled())
  expect(pieces.liveAtFinder).toBe(0)
  expect(moved).toHaveBeenNthCalledWith(1, {
    reader: 'converter',
    reason: 'converter',
    said: { answer: 'silent', stage: 'first_byte' },
    timing: { converterMs: 7000, proxyMs: 0 },
  })
  expect(told).toHaveBeenCalledExactlyOnceWith(false)
  play.stop()
  file.dispose()
})

test('a converter the server knows is down is not waited for: the Finder reads first (#5111)', async () => {
  mediaSource()
  const pieces = muteConverter(ranged)
  const file = (await early({ ...converter(), last: true }, () => undefined))!
  expect(file.reader).toBe('proxy')
  expect(pieces.asked).toBe(0)
  expect(asked).not.toContain('converter')
  file.dispose()
})

test('a converter known to be down is still tried when the Finder refuses the file (#5111)', async () => {
  mediaSource()
  const pieces = muteConverter(() => new Response(null, { status: 409 }))
  const file = (await early({ ...converter(), last: true }, () => undefined))!
  expect(file.reader).toBe('converter')
  const play = await startsGerman(file)
  await vi.waitFor(() => expect(pieces.asked).toBe(1))
  play.stop()
  file.dispose()
})

test('a converter known to be down is tried after 8 seconds of a Finder that says nothing (#5111)', async () => {
  mediaSource()
  // The fake clock leaves `AbortSignal.timeout` alone.
  vi.spyOn(AbortSignal, 'timeout').mockImplementation((ms) => {
    const over = new AbortController()
    setTimeout(() => over.abort(), ms)
    return over.signal
  })
  const pieces = muteConverter(
    () => new Promise<never>(() => undefined) as never,
  )
  const opening = early({ ...converter(), last: true }, () => undefined)
  await vi.waitFor(() => expect(pieces.liveAtFinder).toBe(0))
  await vi.advanceTimersByTimeAsync(8000)
  const file = (await opening)!
  expect(file.reader).toBe('converter')
  file.dispose()
})

test('the converter gets its 15 seconds again when the Finder refuses the film', async () => {
  mediaSource()
  const pieces = muteConverter(() => new Response(null, { status: 409 }))
  const moved = vi.fn<(left: Left) => void>()
  const file = (await early(converter(), moved))!
  const lost = vi.fn<Lost>()
  await startsGerman(file, lost)
  await vi.advanceTimersByTimeAsync(7000)
  await vi.waitFor(() => expect(pieces.asked).toBe(2))
  expect(file.reader).toBe('converter')
  await vi.advanceTimersByTimeAsync(14_000)
  expect(lost).not.toHaveBeenCalled()
  await vi.advanceTimersByTimeAsync(1100)
  expect(lost).toHaveBeenCalledExactlyOnceWith('converter', {
    answer: 'silent',
    stage: 'first_byte',
  })
  expect(moved).not.toHaveBeenCalled()
  file.dispose()
})

test('a converter that sent its first bytes keeps its 15 seconds', async () => {
  mediaSource()
  const pieces = muteConverter(ranged, mp4Box('ftyp'))
  const file = (await early(converter(), () => undefined))!
  const play = await startsGerman(file)
  await vi.advanceTimersByTimeAsync(14_000)
  expect(pieces.liveAtFinder).toBeUndefined()
  await vi.advanceTimersByTimeAsync(1100)
  await vi.waitFor(() => expect(file.reader).toBe('proxy'))
  play.stop()
  file.dispose()
})

test('a play left before the 7 seconds asks the Finder for nothing', async () => {
  mediaSource()
  const pieces = muteConverter(ranged)
  const file = (await early(converter(), () => undefined))!
  const play = await startsGerman(file)
  await vi.advanceTimersByTimeAsync(5000)
  play.stop()
  await vi.advanceTimersByTimeAsync(20_000)
  expect(pieces).toMatchObject({ asked: 1, live: 0, liveAtFinder: undefined })
  file.dispose()
})

test('mid-stream converter silence timeout remains 10 seconds once film has started', async () => {
  mediaSource()

  const firstPiece = new Uint8Array([
    ...mp4Box('ftyp'),
    ...mp4Box('moov'),
    ...mp4Box('moof'),
    ...mp4Box('mdat'),
  ])
  let calls = 0
  let secondSignal: AbortSignal | undefined
  vi.stubGlobal('fetch', (_url: string, init?: RequestInit) => {
    calls++
    if (calls === 1) {
      return Promise.resolve(
        new Response(
          new ReadableStream({
            start(controller) {
              controller.enqueue(firstPiece)
              controller.close()
            },
          }),
          { status: 200 },
        ),
      )
    }
    return new Promise<Response>((_, reject) => {
      secondSignal = init?.signal ?? undefined
      secondSignal?.addEventListener(
        'abort',
        () => reject(new DOMException('Aborted', 'AbortError')),
        { once: true },
      )
    })
  })

  const file = await openTracks(LINK, { converted: converter() })
  const lost = vi.fn<Lost>()
  await startsGerman(file!, lost)
  await vi.waitFor(() => expect(secondSignal).toBeDefined())
  await vi.advanceTimersByTimeAsync(9_000)
  expect(secondSignal!.aborted).toBe(false)
  await vi.advanceTimersByTimeAsync(1_000)
  expect(secondSignal!.aborted).toBe(true)
  file!.dispose()
})

test('a header without a usable fragment exhausts just that conversion in this play', async () => {
  mediaSource()
  const pieces = vi.fn<() => Promise<Response>>(
    async () => new Response(mp4Box('ftyp')),
  )
  vi.stubGlobal('fetch', pieces)
  const file = (await openTracks(LINK, { converted: converter() }))!
  const lost = vi.fn<Lost>()
  await startsGerman(file, lost)
  await vi.advanceTimersByTimeAsync(5000)
  expect(lost).toHaveBeenCalledWith('converter', {
    answer: 'empty',
    stage: 'fragment',
  })
  const count = pieces.mock.calls.length
  await startsGerman(file, lost)
  await vi.advanceTimersByTimeAsync(5000)
  expect(lost).toHaveBeenCalledTimes(2)
  expect(pieces).toHaveBeenCalledTimes(count)
  await file.start(document.createElement('video'), 1, 0, lost)
  await vi.advanceTimersByTimeAsync(5000)
  expect(pieces.mock.calls.length).toBeGreaterThan(count)
  file.dispose()
})

test('decode failure after film is distinct from an empty piece and stops its reader', async () => {
  mediaSource()
  const clip = new Uint8Array([
    ...mp4Box('moov'),
    ...mp4Box('moof'),
    ...mp4Box('mdat'),
  ])
  const pieces = vi.fn<() => Promise<Response>>(async () => new Response(clip))
  vi.stubGlobal('fetch', pieces)
  const video = document.createElement('video')
  const file = (await openTracks(LINK, { converted: converter() }))!
  const lost = vi.fn<Lost>()
  await file.start(video, 2, 0, lost)
  await vi.advanceTimersByTimeAsync(0)
  Object.defineProperty(video, 'error', { value: { code: 3, message: LINK } })
  video.dispatchEvent(new Event('error'))
  await vi.advanceTimersByTimeAsync(0)
  expect(lost).toHaveBeenCalledExactlyOnceWith('format', {
    answer: 'decode',
    stage: 'playback',
  })
  const count = pieces.mock.calls.length
  await startsGerman(file, lost)
  await vi.advanceTimersByTimeAsync(5000)
  expect(pieces).toHaveBeenCalledTimes(count)
  file.dispose()
})

test('a switch with partial bytes shares its expired request with startup but not with a new play', async () => {
  mediaSource()
  const fetchPiece = vi.fn<
    (url: string, init: RequestInit) => Promise<Response>
  >(
    async (_url: string, { signal }: RequestInit) =>
      new Response(
        new ReadableStream({
          start(controller) {
            controller.enqueue(mp4Box('ftyp'))
            signal!.addEventListener('abort', () =>
              controller.error(new TypeError('closed')),
            )
          },
        }),
      ),
  )
  vi.stubGlobal('fetch', fetchPiece)
  const converted = converter()
  const file = (await openTracks(LINK, { converted }))!
  const failed = file
    .play(document.createElement('video'), 2, 0)
    .catch((error: unknown) => error)
  await vi.advanceTimersByTimeAsync(15000)
  expect(await failed).toMatchObject({
    converter: { stage: 'fragment', answer: 'silent' },
  })
  const lost = vi.fn<Lost>()
  await startsGerman(file, lost)
  await vi.advanceTimersByTimeAsync(0)
  expect(lost).toHaveBeenCalledOnce()
  expect(fetchPiece).toHaveBeenCalledOnce()
  const fresh = (await openTracks(LINK, { converted }))!
  const play = await startsGerman(fresh, lost)
  await vi.advanceTimersByTimeAsync(0)
  expect(fetchPiece).toHaveBeenCalledTimes(2)
  play.stop()
  await vi.advanceTimersByTimeAsync(15000)
  expect(lost).toHaveBeenCalledOnce()
  fresh.dispose()
  file.dispose()
})

test('fresh readers share only an exhausted conversion with the same route, file, quality and second', async () => {
  mediaSource()
  const ask = vi.fn<(url: string) => Promise<Response>>(
    async () => new Response(null),
  )
  vi.stubGlobal('fetch', ask)
  const attempt = conversionAttempt()
  const source = converter()
  const about = (await source.ask())!
  async function requests(
    route: string,
    download: string,
    quality: string,
    at: number,
  ) {
    const converted = {
      ...source,
      download,
      failures: attempt(route),
      ask: async () => ({ ...about, download, quality }),
    }
    const file = (await openTracks(LINK, { converted }))!
    const before = ask.mock.calls.length
    const lost = vi.fn<Lost>()
    await file.start(document.createElement('video'), 1, at, lost)
    await vi.advanceTimersByTimeAsync(5000)
    expect(lost).toHaveBeenCalledExactlyOnceWith('converter', {
      answer: 'empty',
      stage: 'first_byte',
    })
    file.dispose()
    return ask.mock.calls.length - before
  }
  expect(await requests('A', 'film', 'full', 10)).toBe(3)
  expect(ask.mock.calls.map(([url]) => new URL(url).search)).toEqual([
    '?t=10',
    '?t=10',
    '?t=7',
  ])
  expect(await requests('A', 'film', 'full', 10.9)).toBe(0)
  expect(await requests('A', 'film', 'full', 11)).toBe(3)
  expect(await requests('A', 'film', '1080p_8mbps', 10)).toBe(3)
  expect(await requests('A', 'other', 'full', 10)).toBe(3)
  expect(await requests('B', 'film', 'full', 10)).toBe(3)
})

test('a deliberate recovery probe with a complete fragment reopens the failed piece', async () => {
  mediaSource()
  let recovered = false
  const ask = vi.fn<() => Promise<Response>>(
    async () =>
      new Response(
        recovered
          ? new Uint8Array([
              ...mp4Box('moov'),
              ...mp4Box('moof'),
              ...mp4Box('mdat'),
            ])
          : null,
      ),
  )
  vi.stubGlobal('fetch', ask)
  const file = (await openTracks(LINK, { converted: converter() }))!
  const lost = vi.fn<Lost>()
  await startsGerman(file, lost)
  await vi.advanceTimersByTimeAsync(5000)
  expect(lost).toHaveBeenCalledOnce()
  recovered = true
  expect(await file.gives!(2, 0)).toBe(true)
  const count = ask.mock.calls.length
  const playback = await startsGerman(file, lost)
  await vi.advanceTimersByTimeAsync(0)
  expect(ask.mock.calls.length).toBeGreaterThan(count)
  expect(lost).toHaveBeenCalledOnce()
  playback.stop()
  file.dispose()
})

test('an earlier piece with only a header keeps the original deadline and a stop cancels it', async () => {
  mediaSource()
  const reads: AbortSignal[] = []
  vi.stubGlobal('fetch', async (url: string, { signal }: RequestInit) => {
    if (url.endsWith('?t=10')) return new Response(null)
    reads.push(signal!)
    return new Response(
      new ReadableStream({
        start(controller) {
          controller.enqueue(mp4Box('ftyp'))
          signal!.addEventListener('abort', () =>
            controller.error(new TypeError('closed')),
          )
        },
      }),
    )
  })
  const lost = vi.fn<Lost>()
  for (const cancel of [true, false]) {
    const file = (await openTracks(LINK, { converted: converter() }))!
    const play = await file.start(document.createElement('video'), 2, 10, lost)
    await vi.advanceTimersByTimeAsync(2100)
    expect(reads.at(-1)?.aborted).toBe(false)
    if (cancel) play.stop()
    await vi.advanceTimersByTimeAsync(12900)
    expect(reads.at(-1)?.aborted).toBe(true)
    expect(lost).toHaveBeenCalledTimes(cancel ? 0 : 1)
    file.dispose()
  }
})

test('a timed out original closes before conversion and leaves the authorized Motor available', async () => {
  mediaSource()
  const deadline = new AbortController()
  vi.spyOn(AbortSignal, 'timeout').mockReturnValueOnce(deadline.signal)
  const reading = Promise.withResolvers<AbortSignal>()
  localReader(originalClip(), true, (init) => {
    const signal = init!.signal!
    reading.resolve(signal)
    return new Promise<Response>((_, reject) => {
      signal.addEventListener('abort', () => {
        asked.push('closed')
        reject(new DOMException('Aborted', 'AbortError'))
      })
    })
  })
  const file = (await listTracks(LINK, {
    converted: converter(),
    proxy: PROXY,
  }))!
  const playing = startsGerman(file)
  const range = await reading.promise
  deadline.abort()
  const playback = await playing
  await vi.advanceTimersByTimeAsync(5000)
  expect(range.aborted).toBe(true)
  expect(file.reader).toBe('motor')
  expect(asked.indexOf('closed')).toBeLessThan(
    asked.findIndex((url) => url.includes('ger1')),
  )
  expect(asked.indexOf(relay)).toBeGreaterThan(
    asked.findIndex((url) => url.includes('ger1')),
  )
  expect(asked).not.toContain(own)
  playback.stop()
  file.dispose()
})

test('two unavailable downloads leave other files and a fresh attempt eligible', async () => {
  mediaSource()
  linkHosts()
  const first = converter()
  const told: [string, boolean][] = []
  for (const source of [first, converter()]) {
    const failures = conversionAttempt()()
    const { download } = source
    failures.heard(download, (gave) => told.push([download, gave]))
    const converted = { ...source, failures }
    const file = (await openTracks(LINK, { converted }))!
    const lost = vi.fn<Lost>()
    await startsGerman(file, lost)
    await vi.advanceTimersByTimeAsync(5000)
    expect(lost).toHaveBeenCalledOnce()
    file.dispose()
  }
  // Whether it is an outage, the server finds out for everyone (#4917).
  expect(told.map(([, gave]) => gave)).toEqual([false, false])
  expect(converterRests('healthy')).toBe(false)
  expect(converterRests(first.download)).toBe(false)
})

test('a 451 during language recovery stops polling and forbids another track or second', async () => {
  mediaSource()
  const source = converter()
  const about = (await source.ask())!
  about.audio[0].codec = 'aac'
  const failures = conversionAttempt()()
  const converted = { ...source, failures, ask: async () => about }
  const steps: object[] = []
  let probes = 0
  vi.stubGlobal('fetch', async (url: string) => {
    if (url === LINK) return cors()
    return new Response(null, { status: ++probes === 1 ? 503 : 451 })
  })
  const video = document.createElement('video')
  Object.defineProperty(video, 'readyState', {
    value: HTMLMediaElement.HAVE_NOTHING,
  })
  vi.spyOn(document, 'hidden', 'get').mockReturnValue(false)
  startFile(
    video,
    LINK,
    () => ({
      time: 0,
      languages: ['de'],
      another: async () => 'another',
      note: (step) => void steps.push(step),
    }),
    { converted },
  )
  await soon(() => expect(video.getAttribute('src')).toBe(LINK))
  await vi.advanceTimersByTimeAsync(100_000)
  expect(probes).toBe(2)
  expect(
    steps.filter((step) => 'status' in step && step.status === 451),
  ).toEqual([
    {
      step: 'conversion',
      reason: 'probe/first_byte',
      format: 'server',
      origin: 'converter/refused',
      status: 451,
    },
  ])
  await expect(openTracks(LINK, { converted })).rejects.toMatchObject({
    converter: { status: 451 },
  })
})

test('a network cut followed by film leaves one sanitized step', async () => {
  mediaSource()
  let asks = 0
  vi.stubGlobal('fetch', async (url: string) => {
    if (url === LINK) return cors()
    if (++asks === 1) throw new TypeError('private link')
    return new Response(
      new Uint8Array([...mp4Box('moov'), ...mp4Box('moof'), ...mp4Box('mdat')]),
    )
  })
  const source = converter()
  const about = (await source.ask())!
  const steps: object[] = []
  startFile(
    document.createElement('video'),
    LINK,
    () => ({
      time: 0,
      languages: ['de'],
      note: (step) => void steps.push(step),
    }),
    { converted: { ...source, ask: async () => ({ ...about, duration: 20 }) } },
  )
  await soon(() => expect(asks).toBe(2))
  expect(
    steps.filter(
      (step) => 'origin' in step && String(step.origin).startsWith('converter'),
    ),
  ).toEqual([
    {
      step: 'conversion',
      reason: 'retry/first_byte',
      format: 'server',
      origin: 'converter/unreachable',
    },
  ])
})

test.each([
  ['network', 'unreachable', 'first_byte'],
  ['timeout', 'silent', 'first_byte'],
  ['malformed', 'decode', 'fragment'],
  ['oversized', 'decode', 'fragment'],
  ['cancel', undefined, undefined],
] as const)(
  'recovery probe (%s) reports only the failure category and stage',
  async (kind, answer, stage) => {
    mediaSource()
    const deadline = new AbortController()
    vi.spyOn(AbortSignal, 'timeout').mockReturnValue(deadline.signal)
    const trouble = vi.fn<NonNullable<Conversion['trouble']>>()
    const file = (await openTracks(LINK, {
      converted: { ...converter(), trouble },
    }))!
    hangingFetch()
    if (kind === 'network')
      vi.stubGlobal('fetch', async () => {
        throw new TypeError('private link')
      })
    if (kind === 'malformed')
      vi.stubGlobal('fetch', async () => new Response(new Uint8Array(8)))
    if (kind === 'oversized') {
      const moof = mp4Box('moof', 8)
      new DataView(moof.buffer).setUint32(8, 100)
      vi.stubGlobal(
        'fetch',
        async () =>
          new Response(
            new Uint8Array([...mp4Box('moov'), ...moof, ...mp4Box('mdat')]),
          ),
      )
    }
    const probe = file.gives!(2, 0)
    if (kind === 'timeout') deadline.abort()
    if (kind === 'cancel') file.dispose()
    expect(await probe).toBe(false)
    expect(trouble.mock.calls).toEqual(
      kind === 'cancel' ? [] : [['probe', { answer, stage }]],
    )
    file.dispose()
  },
)

test('subtitle sync does not reopen a download denied by a converter probe', async () => {
  mediaSource()
  const { readSpeech } = await import('./speech-reading')
  const converted = { ...converter(), failures: conversionAttempt()() }
  vi.stubGlobal('fetch', async () => new Response(null, { status: 451 }))
  const file = (await openTracks(LINK, { converted }))!
  expect(await file.gives!(2, 0)).toBe('refused')
  expect(
    await readSpeech({
      url: LINK,
      converted,
      audio: { id: 1 },
      from: 10,
      seconds: 20,
      signal: new AbortController().signal,
    }),
  ).toEqual({ unreadable: true })
  expect(asked).toEqual(['converter'])
  file.dispose()
})
