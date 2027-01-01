// @vitest-environment happy-dom
// How much of the film the page holds ahead of what plays, in the streams it
// builds itself (#3726): from the file, and from Real-Debrid's converter.
import {
  BufferTarget,
  EncodedAudioPacketSource,
  EncodedPacket,
  EncodedVideoPacketSource,
  MkvOutputFormat,
  Output,
} from 'mediabunny'
import {
  beforeAll,
  beforeEach,
  describe,
  expect,
  test,
  vi,
} from 'vite-plus/test'
import { converterWorked, type Conversion } from '@filmes/finder/converted-file'
import {
  holdReading,
  pinEpisode,
  followEpisode,
  playlistReading,
  readingRests,
} from '@filmes/finder/media-reading'
import { holdsWithNetwork } from '@filmes/finder/playback-outcome'
import type { EmbeddedFile, Lost } from './embedded-file'
import { leaveStart, startFile, type FileStart } from './file-start'
import { listTracks, openTracks } from './open-file'

const FILE = 'https://vod.example/film.mkv'
const FILM = 400
/** The film a piece of the converter brings, in seconds. */
const PIECE = 20

/** A film of `FILM` seconds, a key frame in each. */
async function film() {
  const target = new BufferTarget()
  const output = new Output({ format: new MkvOutputFormat(), target })
  const picture = new EncodedVideoPacketSource('vp8')
  output.addVideoTrack(picture)
  const sound = new EncodedAudioPacketSource('mp3')
  output.addAudioTrack(sound, { languageCode: 'deu' })
  await output.start()
  for (let at = 0; at < FILM; at++) {
    const packet = new EncodedPacket(new Uint8Array(64), 'key', at, 1)
    await picture.add(packet, {
      decoderConfig: { codec: 'vp8', codedWidth: 64, codedHeight: 64 },
    })
    await sound.add(packet, {
      decoderConfig: { codec: 'mp3', numberOfChannels: 2, sampleRate: 48000 },
    })
  }
  await output.finalize()
  return new Uint8Array(target.buffer!)
}

let clip: Uint8Array<ArrayBuffer>
beforeAll(async () => {
  clip = await film()
})

/** One box of an MP4, with nothing in it. */
function box(name: string) {
  const bytes = new Uint8Array(8)
  new DataView(bytes.buffer).setUint32(0, 8)
  bytes.set(new TextEncoder().encode(name), 4)
  return bytes
}
const piece = () =>
  new Response(
    new Blob([
      box('moov'),
      ...Array.from({ length: PIECE }, () => [box('moof'), box('mdat')]).flat(),
    ]),
  )

function fileRange(init?: RequestInit) {
  const asked = new Headers(init?.headers).get('range') ?? ''
  const [, from, to] = /^bytes=(\d+)-(\d*)$/.exec(asked)!
  const end = to ? Math.min(Number(to), clip.length - 1) : clip.length - 1
  return new Response(clip.slice(Number(from), end + 1), {
    status: 206,
    headers: { 'content-range': `bytes ${from}-${end}/${clip.length}` },
  })
}

/** The seconds of film the element holds. */
let from: number
let until: number
/** How many the browser's buffer takes. */
let room: number
let element: HTMLVideoElement
/** The page reads no more until the film goes on. */
let waits: boolean

class Buffer extends EventTarget {
  updating = false
  timestampOffset = 0
  mode = 'segments'
  get buffered() {
    return element.buffered
  }
  appendBuffer(bytes: Uint8Array) {
    const text = new TextDecoder('latin1').decode(bytes)
    const seconds = text.split('mdat').length - 1
    if (until + seconds - from > room)
      throw new DOMException('Full', 'QuotaExceededError')
    until += seconds
    this.updated()
  }
  remove(_: number, end: number) {
    from = Math.min(Math.max(from, end), until)
    this.updated()
  }
  abort() {}
  private updated() {
    this.updating = true
    queueMicrotask(() => {
      this.updating = false
      this.dispatchEvent(new Event('updateend'))
    })
  }
}
class Media extends EventTarget {
  static isTypeSupported = () => true
  readyState = 'open'
  duration = 0
  addSourceBuffer = () => new Buffer()
  endOfStream() {}
}

/** The network this device says it is on. */
function network(type?: string) {
  vi.stubGlobal(
    'navigator',
    Object.assign(Object.create(navigator) as Navigator, {
      connection: Object.assign(new EventTarget(), { type }),
    }),
  )
}
/** The device: touched with a finger, or with a mouse. */
const pointer = (coarse: boolean) =>
  vi.stubGlobal('matchMedia', () => ({ matches: coarse }))

beforeEach(() => {
  from = 0
  until = 0
  room = Infinity
  element = document.createElement('video')
  waits = false
  const listen = element.addEventListener.bind(element)
  vi.spyOn(element, 'addEventListener').mockImplementation(
    (type: string, heard: unknown, options?: unknown) => {
      if (type === 'timeupdate') {
        waits = true
        ;(options as { signal: AbortSignal }).signal.addEventListener(
          'abort',
          () => (waits = false),
        )
      }
      listen(type, heard as EventListener, options as AddEventListenerOptions)
    },
  )
  Object.defineProperties(element, {
    currentTime: { writable: true, value: 0 },
    readyState: { value: 4 },
    buffered: {
      get: () => ({
        length: until > from ? 1 : 0,
        start: () => from,
        end: () => until,
      }),
    },
  })
  pointer(false)
  vi.stubGlobal('MediaSource', Media)
  vi.spyOn(URL, 'createObjectURL').mockImplementation((media) => {
    queueMicrotask(() =>
      (media as unknown as Media).dispatchEvent(new Event('sourceopen')),
    )
    return 'blob:film'
  })
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) =>
    url.startsWith('https://converter.example') ? piece() : fileRange(init),
  )
  return () => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
    converterWorked()
  }
})

const converter = (): Conversion => {
  const about = async () => ({
    download: 'D' + Math.random(),
    url: 'https://converter.example/film/{audio}.{format}',
    duration: FILM,
    video: 'h264',
    audio: [{ track: 'ger1', language: 'de', codec: 'aac' }],
  })
  return {
    download: 'D',
    oneLanguage: false,
    about,
    ask: about,
    leave: () => undefined,
  }
}

/** Plays the film from its start. */
async function plays(converted: boolean) {
  const file = await openTracks(
    FILE,
    converted ? { converted: converter() } : {},
  )
  const lost = vi.fn<Lost>()
  const playback = await file!.start(element, file!.tracks[0]!.id, 0, lost)
  return {
    lost,
    stop: () => {
      playback.stop()
      file!.dispose()
    },
  }
}

/** The film goes on to `time`. */
function reaches(time: number) {
  element.currentTime = time
  element.dispatchEvent(new Event('timeupdate'))
}

/** The buffer goes past `seconds`, then rests; gives where it ends. */
async function restsPast(seconds: number) {
  await vi.waitFor(() => {
    expect(until).toBeGreaterThanOrEqual(seconds)
    expect(waits).toBe(true)
  }, 5000)
  return until
}

test('only the requested episode rendition remains available to the reader', () => {
  const level = (height: number) => ({
    height,
    audioGroups: ['voices'],
    subtitleGroups: ['dialogue'],
    details: {
      fragments: [{ start: 0, duration: 40, cc: 0, programDateTime: 1000 }],
    },
  })
  const levels = [level(720), level(1080), level(2160)]
  const engine = {
    levels,
    firstAutoLevel: 0,
    removeLevel(index: number) {
      levels.splice(index, 1)
    },
  }
  const high = levels[2]
  expect(pinEpisode(engine, 2160, 2160)).toBe(true)
  expect(levels).toEqual([high])
  expect(pinEpisode(engine, 1080, 2160)).toBe(false)
})

function episodeReader(local: boolean, first = 0) {
  const video = document.createElement('video')
  let bufferedEnd = 45
  Object.defineProperties(video, {
    currentTime: { value: 7, writable: true },
    duration: { value: local ? 89.999999 : 90 },
    paused: { value: false },
    readyState: { value: 4 },
    buffered: {
      value: { length: 1, start: () => 0, end: () => bufferedEnd },
    },
  })
  const level = (height: number) => ({
    height,
    uri: 'https://vod.example/' + height,
    videoCodec: 'avc1',
    audioGroups: ['a'],
    bitrate: height * 1000,
  })
  const levels = [level(720), level(1080), level(2160)]
  const engine = {
    media: video,
    levels,
    firstAutoLevel: first,
    currentLevel: first,
    autoLevelCapping: -1,
    bandwidthEstimate: local ? 1000 : 5_000_000,
    nextAutoLevel: 0,
    audioTrack: 0,
    audioTracks: [{ groupId: 'a', url: 'https://vod.example/de', lang: 'de' }],
    removeLevel(index: number) {
      levels.splice(index, 1)
    },
  }
  const proof = levels.map(({ uri, height }) => ({
    uri,
    episode: 'tt123',
    local,
    duration: 90,
    timeline: 'source-clock',
    edits: height === 2160 ? 'recut' : 'theatrical',
    audio: 'https://vod.example/de',
    subtitles: null,
  }))
  const release = followEpisode(engine, 'tt123', ['de'], proof, 2160)
  return {
    video,
    levels,
    engine,
    release,
    bufferTo: (end: number) => {
      bufferedEnd = end
      video.dispatchEvent(new Event('timeupdate'))
    },
  }
}

test.each([false, true])(
  'repeated drains require sustained recovery on the same timeline (local %s)',
  (local) => {
    const { engine, video, release, bufferTo } = episodeReader(local)
    bufferTo(45)
    for (const seconds of [4, 8, 16]) {
      expect(engine.autoLevelCapping).toBe(1)
      engine.currentLevel = 1
      bufferTo(video.currentTime + 12)
      expect(engine.autoLevelCapping).toBe(0)
      engine.currentLevel = 0
      bufferTo(video.currentTime + 35)
      for (let i = 0; i < seconds; i++) {
        release?.loaded()
        expect(engine.autoLevelCapping).toBe(0)
        video.currentTime++
        bufferTo(video.currentTime + 35)
      }
    }
    expect(engine.autoLevelCapping).toBe(1)
    expect(engine.media).toBe(video)
    release?.()
  },
)

test('a high start can fall and recover only with fresh delivery after a seek', () => {
  const { engine, video, release, bufferTo } = episodeReader(false, 1)
  expect(engine.levels.map((l) => l.height)).toEqual([720, 1080])
  engine.bandwidthEstimate = 900_000
  bufferTo(45)
  expect(engine.autoLevelCapping).toBe(0)
  engine.currentLevel = 0
  engine.bandwidthEstimate = 5_000_000
  bufferTo(45)
  video.dispatchEvent(new Event('seeking'))
  video.currentTime = 30
  release?.loaded()
  video.dispatchEvent(new Event('seeked'))
  bufferTo(65)
  video.currentTime += 4
  bufferTo(65)
  expect(engine.autoLevelCapping).toBe(0)
  bufferTo(69)
  expect(engine.autoLevelCapping).toBe(1)
  release?.()
})

test.each(['main', 'audio'])(
  'a nonfatal Motor %s timeout allows another attempt after recovery',
  (type) => {
    const { engine, video, release, bufferTo } = episodeReader(true)
    bufferTo(45)
    expect(engine.nextAutoLevel).toBe(1)
    release?.onError('hlsError', {
      details: 'fragLoadTimeOut',
      fatal: false,
      frag: { type, start: 32, end: 40, level: type === 'audio' ? 2 : 1 },
    })
    bufferTo(45)
    expect(engine.nextAutoLevel).toBe(0)
    video.currentTime += 4
    bufferTo(49)
    expect(engine.nextAutoLevel).toBe(1)
    release?.()
  },
)

test('one drain at the lowest level still requires four seconds of delivery', () => {
  const { engine, video, release, bufferTo } = episodeReader(true)
  bufferTo(19)
  bufferTo(19)
  bufferTo(42)
  expect(engine.nextAutoLevel).toBe(0)
  video.currentTime += 4
  bufferTo(46)
  expect(engine.nextAutoLevel).toBe(1)
  release?.()
})

test.each([403, 502])(
  'a failed Motor fragment is reconsidered only after a transient response (%i)',
  (code) => {
    const { engine, video, release, bufferTo } = episodeReader(true)
    bufferTo(45)
    const failure = {
      details: 'fragLoadError',
      fatal: false,
      response: { code },
      frag: { type: 'main', start: 32, end: 40, level: 1 },
    }
    release?.onError('hlsError', failure)
    expect(engine.nextAutoLevel).toBe(0)
    bufferTo(45)
    video.currentTime += 4
    bufferTo(49)
    expect(engine.nextAutoLevel).toBe(code === 502 ? 1 : 0)
    release?.()
  },
)

test.each(['drain', 'seek', 'replacement'])(
  'a late UHD refusal applies only to the same playback attempt after %s',
  (event) => {
    const reader = episodeReader(true)
    reader.bufferTo(45)
    expect(reader.engine.nextAutoLevel).toBe(1)
    reader.bufferTo(19)
    expect(reader.engine.nextAutoLevel).toBe(0)
    if (event === 'seek') {
      reader.video.dispatchEvent(new Event('seeking'))
      reader.video.currentTime = 2
      reader.video.dispatchEvent(new Event('seeked'))
    }
    if (event === 'replacement') reader.release?.()
    const active = event === 'replacement' ? episodeReader(true) : reader
    reader.release?.onError('hlsError', {
      details: 'fragLoadError',
      fatal: false,
      response: { code: 403 },
      frag: {
        type: 'main',
        level: 1,
        start: 32,
        end: 40,
        stats: { loading: { start: 0 } },
      },
    })
    active.bufferTo(45)
    active.video.currentTime += 4
    active.bufferTo(49)
    expect(active.engine.nextAutoLevel).toBe(event === 'drain' ? 0 : 1)
    active.release?.()
  },
)

test.each(['paused', 'resumed'])(
  'a UHD refusal while %s still belongs to the same scene',
  (when) => {
    const { video, engine, bufferTo, release } = episodeReader(true)
    bufferTo(45)
    expect(engine.nextAutoLevel).toBe(1)
    video.dispatchEvent(new Event('pause'))
    if (when === 'resumed') video.dispatchEvent(new Event('playing'))
    release?.onError('hlsError', {
      details: 'fragLoadError',
      fatal: false,
      response: { code: 403 },
      frag: {
        type: 'main',
        level: 1,
        start: 32,
        end: 40,
        stats: { loading: { start: 0 } },
      },
    })
    if (when === 'paused') video.dispatchEvent(new Event('playing'))
    bufferTo(45)
    video.currentTime += 4
    bufferTo(49)
    expect(engine.nextAutoLevel).toBe(0)
    release?.()
  },
)

test('a pause discards partial recovery and ignores delivery while paused', () => {
  const { video, engine, bufferTo, release } = episodeReader(true)
  bufferTo(45)
  bufferTo(19)
  bufferTo(42)
  video.currentTime += 3
  video.dispatchEvent(new Event('pause'))
  bufferTo(55)
  release?.loaded()
  video.dispatchEvent(new Event('playing'))
  bufferTo(55)
  video.currentTime++
  bufferTo(56)
  expect(engine.nextAutoLevel).toBe(0)
  video.currentTime += 3
  bufferTo(59)
  expect(engine.nextAutoLevel).toBe(1)
  release?.()
})

test('a delayed response from before a seek cannot lower the new scene', () => {
  const { video, engine, release, bufferTo } = episodeReader(true)
  bufferTo(45)
  video.dispatchEvent(new Event('seeking'))
  video.currentTime = 42
  video.dispatchEvent(new Event('seeked'))
  bufferTo(80)
  release?.onError('hlsError', {
    details: 'fragLoadError',
    fatal: false,
    frag: { type: 'main', level: 1, start: 32, end: 40 },
  })
  expect(engine.nextAutoLevel).toBe(1)
  release?.()
})

test('a commentary with the same language cannot authorize adaptation', () => {
  const { engine, bufferTo } = episodeReader(false)
  Object.assign(engine.audioTracks[0]!, { name: 'Director commentary' })
  bufferTo(45)
  expect(engine.autoLevelCapping).toBe(0)
})

test('a resize changes future episode fragments without reopening the video', () => {
  vi.spyOn(window, 'innerWidth', 'get').mockReturnValue(1920)
  vi.spyOn(window, 'innerHeight', 'get').mockReturnValue(1080)
  for (const local of [false, true]) {
    const { video, engine, bufferTo, release } = episodeReader(local)
    let width = 640
    Object.defineProperties(video, {
      clientWidth: { get: () => width },
      clientHeight: { value: 1080 },
    })
    bufferTo(45)
    expect(engine.autoLevelCapping).toBe(0)
    width = 1440
    bufferTo(45)
    expect(engine.autoLevelCapping).toBe(1)
    width = 640
    bufferTo(45)
    expect(engine.autoLevelCapping).toBe(0)
    expect(engine.media).toBe(video)
    expect(video.currentTime).toBe(7)
    release?.()
  }
})

test.each(['pause', 'seeking'])(
  'a verified episode follows the output again after %s',
  (event) => {
    vi.spyOn(window, 'innerWidth', 'get').mockReturnValue(1920)
    vi.spyOn(window, 'innerHeight', 'get').mockReturnValue(1080)
    for (const local of [false, true]) {
      const { video, engine, bufferTo, release } = episodeReader(local)
      let width = 1920
      Object.defineProperties(video, {
        clientWidth: { get: () => width },
        clientHeight: { value: 1080 },
      })
      bufferTo(45)
      expect(engine.autoLevelCapping).toBe(1)
      video.dispatchEvent(new Event(event))
      bufferTo(45)
      release?.loaded()
      expect(engine.autoLevelCapping).toBe(0)
      expect(engine.nextAutoLevel).toBe(0)

      const resume = event === 'pause' ? 'playing' : 'seeked'
      video.dispatchEvent(new Event(resume))
      bufferTo(45)
      expect(engine.autoLevelCapping).toBe(1)
      expect(engine.nextAutoLevel).toBe(local ? 1 : 0)
      width = 640
      bufferTo(45)
      expect(engine.autoLevelCapping).toBe(0)
      expect(engine.nextAutoLevel).toBe(0)
      expect(engine.media).toBe(video)
      expect(video.currentTime).toBe(7)

      video.dispatchEvent(new Event(event))
      release?.()
      width = 1920
      video.dispatchEvent(new Event(resume))
      bufferTo(45)
      expect(engine.autoLevelCapping).toBe(0)
    }
  },
)

test('late Motor callbacks leave a subsequent manual choice alone', () => {
  const { video, engine, release, bufferTo } = episodeReader(true)
  video.dispatchEvent(new Event('pause'))
  release?.()
  engine.autoLevelCapping = 1
  engine.nextAutoLevel = 1
  video.dispatchEvent(new Event('playing'))
  bufferTo(10)
  release?.loaded()
  release?.onError('hlsError', { details: 'fragLoadError', fatal: true })
  expect(engine.autoLevelCapping).toBe(1)
  expect(engine.nextAutoLevel).toBe(1)
})

test('the Motor sustains a covered switch but releases low reserve and incomplete appends', () => {
  const { video, engine, release, bufferTo } = episodeReader(true)
  bufferTo(45)
  expect(engine.nextAutoLevel).toBe(1)
  engine.nextAutoLevel = -1
  release?.loaded()
  expect(engine.nextAutoLevel).toBe(1)
  bufferTo(26)
  expect(engine.nextAutoLevel).toBe(0)
  expect(engine.autoLevelCapping).toBe(0)
  bufferTo(41)
  expect(engine.nextAutoLevel).toBe(0)
  video.currentTime += 4
  bufferTo(45)
  expect(engine.nextAutoLevel).toBe(1)
  const warning = {
    details: 'bufferAppendNoProgress',
    fatal: false,
    frag: { type: 'main', start: 32, end: 40 },
  }
  release?.onError('hlsError', warning)
  expect(engine.autoLevelCapping).toBe(1)
  release?.onError('hlsError', {
    ...warning,
    frag: { ...warning.frag, end: 48 },
  })
  expect(engine.autoLevelCapping).toBe(0)

  bufferTo(60)
  expect(engine.nextAutoLevel).toBe(0)
})

test.each(['bufferStalledError', 'fragLoadError', 'bufferAppendNoProgress'])(
  'a real %s stops the Motor upgrade',
  (details) => {
    const { engine, release, bufferTo } = episodeReader(true)
    bufferTo(45)
    release?.onError('hlsError', {
      details,
      fatal: details === 'bufferAppendNoProgress',
      frag: { type: 'main', start: 32, end: 40 },
    })
    bufferTo(60)
    expect(engine.nextAutoLevel).toBe(0)
  },
)

test('a failed high fragment returns to the low cut even after UHD is visible', () => {
  const { engine, release, bufferTo } = episodeReader(true)
  bufferTo(45)
  engine.currentLevel = 1
  release?.onError('hlsError', {
    details: 'fragLoadError',
    fatal: false,
    frag: { type: 'main', start: 32, end: 40 },
  })
  bufferTo(60)
  expect(engine.autoLevelCapping).toBe(0)
  expect(engine.nextAutoLevel).toBe(0)
})

test.each(['pause', 'seeking', 'error', 'emptied', 'detach', 'local'])(
  'a verified episode can improve until %s',
  (event) => {
    const { video, levels, engine, release } = episodeReader(event === 'local')
    expect(levels.map((l) => l.height)).toEqual([720, 1080])
    expect(engine.autoLevelCapping).toBe(0)
    video.dispatchEvent(new Event('timeupdate'))
    expect(engine.autoLevelCapping).toBe(1)
    expect(engine.nextAutoLevel).toBe(event === 'local' ? 1 : 0)
    if (event === 'detach') release?.()
    else video.dispatchEvent(new Event(event === 'local' ? 'seeking' : event))
    expect(engine.nextAutoLevel).toBe(0)
    video.dispatchEvent(new Event('timeupdate'))
    expect(engine.autoLevelCapping).toBe(0)
    release?.()
  },
)

test('automatic startup fits the video window without overriding a manual pick', () => {
  for (const picked of [undefined, 2160]) {
    const levels = [720, 2160].map((height) => ({ height }))
    const media = document.createElement('video')
    Object.defineProperties(media, {
      clientWidth: { value: 960 },
      clientHeight: { value: 540 },
    })
    const engine = {
      media,
      levels,
      firstAutoLevel: 1,
      removeLevel(index: number) {
        levels.splice(index, 1)
      },
    }
    expect(pinEpisode(engine, picked, 2160)).toBe(true)
    expect(levels).toEqual([{ height: picked ?? 720 }])
  }
})

test('automatic startup keeps the highest rendition fitting the window and profile', () => {
  vi.spyOn(window, 'innerWidth', 'get').mockReturnValue(1920)
  vi.spyOn(window, 'innerHeight', 'get').mockReturnValue(1080)
  for (const ceiling of [2160, 720]) {
    const levels = [360, 720, 1080, 2160].map((height) => ({ height }))
    const media = document.createElement('video')
    Object.defineProperties(media, {
      clientWidth: { value: 1920 },
      clientHeight: { value: 1080 },
    })
    const engine = {
      media,
      levels,
      firstAutoLevel: 3,
      removeLevel(index: number) {
        levels.splice(index, 1)
      },
    }
    expect(pinEpisode(engine, undefined, ceiling)).toBe(true)
    expect(levels).toEqual([{ height: Math.min(1080, ceiling) }])
  }
})

test('automatic startup keeps its first rendition', () => {
  const levels = [720, 1080, 2160].map((height) => ({ height }))
  const engine = {
    levels,
    firstAutoLevel: 1,
    removeLevel(index: number) {
      levels.splice(index, 1)
    },
  }
  expect(pinEpisode(engine, undefined, 2160)).toBe(true)
  expect(levels).toEqual([{ height: 1080 }])
})

test('the reader refuses unavailable 4K and respects the ceiling on automatic startup', () => {
  const levels = [720, 1080].map((height) => ({ height }))
  const engine = {
    levels,
    firstAutoLevel: 1,
    removeLevel(index: number) {
      levels.splice(index, 1)
    },
  }
  expect(pinEpisode(engine, 2160, 2160)).toBe(false)
  expect(pinEpisode(engine, undefined, 720)).toBe(true)
  expect(levels).toEqual([{ height: 720 }])
})

test("the Motor's playlist follows the network during the film", () => {
  network('cellular')
  const { connection } = navigator as unknown as {
    connection: EventTarget & { type: string }
  }
  const goesTo = (type: string) => {
    connection.type = type
    connection.dispatchEvent(new Event('change'))
  }
  const config = { maxBufferLength: 30 }
  const stop = holdsWithNetwork({ engine: { config } })
  goesTo('wifi')
  expect(config.maxBufferLength).toBe(120)
  goesTo('cellular')
  expect(config.maxBufferLength).toBe(30)
  stop?.()
  goesTo('wifi')
  expect(config.maxBufferLength).toBe(30)
})

test("another film has the Motor's playlist wait, and it rests when it holds enough", () => {
  const said: string[] = []
  const engine = {
    config: { maxBufferLength: 30 },
    startLoad: () => void said.push('start'),
    stopLoad: () => void said.push('stop'),
  }
  const reading = playlistReading(element, () => ({ engine }))
  for (const on of [false, true, true, false]) reading.hold(on)
  expect(said).toEqual(['stop', 'start'])
  until = 10
  expect(reading.rests()).toBe(false)
  until = 25
  expect(reading.rests()).toBe(true)
})

describe.each([
  ['the file', false],
  ['the converter', true],
])('from %s', (_, converted) => {
  // The converter gives a whole piece at a time.
  const most = (ahead: number) => ahead + (converted ? PIECE : 0) + 2

  test.each<[string, string | undefined, boolean, number]>([
    ['on Wi-Fi', 'wifi', true, 120],
    ['on a cable', 'ethernet', false, 120],
    ['on a computer that does not say its network', undefined, false, 120],
    ['on mobile data', 'cellular', true, 30],
    ['on a phone that does not say its network', undefined, true, 30],
  ])('%s', async (_, type, coarse, ahead) => {
    network(type)
    pointer(coarse)
    const { stop } = await plays(converted)
    expect(await restsPast(ahead - 2)).toBeLessThanOrEqual(most(ahead))
    stop()
  })

  test('follows the network during the film', async () => {
    network('cellular')
    const { stop } = await plays(converted)
    const before = await restsPast(28)
    network('wifi')
    reaches(5)
    expect(await restsPast(123)).toBeGreaterThan(before)
    stop()
  })

  test('waits while another film reads first, and then goes on', async () => {
    network('cellular')
    const { stop } = await plays(converted)
    const before = await restsPast(28)
    expect(readingRests(element)).toBe(true)
    holdReading(element, true)
    // There is room by now, had it been its turn.
    reaches(20)
    expect(waits).toBe(true)
    expect(until).toBe(before)
    holdReading(element, false)
    expect(await restsPast(48)).toBeGreaterThan(before)
    stop()
  })

  test('a browser that takes less holds what it takes, and the film goes on', async () => {
    network('wifi')
    room = 60
    const { lost, stop } = await plays(converted)
    expect(await restsPast(55)).toBeLessThanOrEqual(60)
    for (const time of [20, 40, 60]) reaches(time)
    await restsPast(91)
    expect(lost).not.toHaveBeenCalled()
    stop()
  })

  test('a browser that takes next to nothing ends the stream, as before', async () => {
    network('wifi')
    room = 3
    const { lost, stop } = await plays(converted)
    await vi.waitFor(() => expect(lost).toHaveBeenCalled(), 5000)
    expect(lost.mock.calls[0]![0]).toBe('memory')
    stop()
  })
})

test.each([
  ['as it starts', startFile],
  [
    'as Voz lists them',
    (_video: HTMLVideoElement, url: string, from: FileStart) =>
      void listTracks(url, { read: from().read }),
  ],
] as const)(
  'says the tracks of a file and its length %s (#4891)',
  async (_, open) => {
    const read =
      vi.fn<(file: Pick<EmbeddedFile, 'tracks' | 'duration'>) => boolean>()
    open(element, FILE, () => ({ time: 0, languages: ['pt-BR'], read }))
    await vi.waitFor(() => expect(read).toHaveBeenCalledOnce())
    const file = read.mock.calls[0]![0]
    expect(file.tracks.map(({ language }) => language)).toEqual(['deu'])
    expect(Math.round(file.duration!)).toBe(FILM)
    leaveStart(element)
  },
)
