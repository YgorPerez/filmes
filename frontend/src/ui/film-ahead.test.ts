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
  upgradeEpisode,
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

test('only aligned episode renditions can improve the next segment in place', () => {
  until = 40
  element.currentTime = 10
  let paused = false
  let seeking = false
  Object.defineProperties(element, {
    paused: { get: () => paused },
    seeking: { get: () => seeking },
  })
  const level = (height: number) => ({
    height,
    bitrate: 4_000_000,
    videoCodec: 'avc1',
    audioGroups: ['voices'],
    subtitleGroups: ['dialogue'],
    details: {
      live: false,
      fragments: [0, 20].map((start) => ({
        start,
        duration: 20,
        cc: 0,
        programDateTime: 1000 + start * 1000,
      })),
    },
  })
  const high = level(2160)
  const engine = {
    media: element,
    levels: [level(720), high],
    currentLevel: 0,
    audioTrack: 0,
    audioTracks: [{ groupId: 'voices', url: 'audio.m3u8' }],
    maxAutoLevel: 1,
    autoLevelEnabled: true,
    bandwidthEstimate: 10_000_000,
    nextAutoLevel: 0,
  }
  const check = () => upgradeEpisode(element, engine, 2160)
  paused = true
  check()
  paused = false
  seeking = true
  check()
  seeking = false
  engine.media = document.createElement('video')
  check()
  engine.media = element
  high.audioGroups = ['dub']
  check()
  high.audioGroups = ['voices']
  high.subtitleGroups = ['other']
  check()
  high.subtitleGroups = ['dialogue']
  const edit = high.details.fragments[1]!
  edit.cc++
  check()
  edit.cc--
  edit.programDateTime++
  check()
  edit.programDateTime--
  upgradeEpisode(element, engine, 1080)
  expect(engine.nextAutoLevel).toBe(0)
  check()
  expect(engine.nextAutoLevel).toBe(1)
  expect(element.currentTime).toBe(10)
  expect(element.paused).toBe(false)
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
      vi.fn<(file: Pick<EmbeddedFile, 'tracks' | 'duration'>) => void>()
    open(element, FILE, () => ({ time: 0, languages: ['pt-BR'], read }))
    await vi.waitFor(() => expect(read).toHaveBeenCalledOnce())
    const file = read.mock.calls[0]![0]
    expect(file.tracks.map(({ language }) => language)).toEqual(['deu'])
    expect(Math.round(file.duration!)).toBe(FILM)
    leaveStart(element)
  },
)
