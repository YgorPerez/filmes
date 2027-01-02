// @vitest-environment happy-dom
// The converted version of a file on the page of a TV (#4026), through the
// `<video>` and the converter's answers: what it asks for, and how much it
// holds.
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  test,
  vi,
} from 'vite-plus/test'
import { ConversionFailures } from '@filmes/finder/converted-file'
import { readingRests } from '@filmes/finder/media-reading'
import { CAST_CAPABILITIES, castPlays } from './cast-files'
import { convertedFilm } from './converted-film'
import { titleSources } from './converted-sources'
import { QualitySearch } from './quality-search'
import { VideoPlayer } from './player'
import type { Troubles } from './trouble'

const LENGTH = 400
/** The film a piece brings, in seconds. */
const PIECE = 30
const MB = 1024 * 1024

/** What the browser's buffer holds, and how much it takes. */
let from: number
let until: number
let room: number
/** The size of a second of film. */
let weight: number
let most: number
let readyState: number
let video: HTMLVideoElement
let pieces: string[]
/** Whether the converter gives film, by the address. */
let gives: (url: string) => boolean

function box(name: string, size = 8) {
  const bytes = new Uint8Array(size)
  new DataView(bytes.buffer).setUint32(0, size)
  bytes.set(new TextEncoder().encode(name), 4)
  return bytes
}
/** A piece that starts at `at`, cut in the middle of its last fragment. */
function piece(at: number) {
  const seconds = Math.min(PIECE, LENGTH - at)
  const fragments = Array.from({ length: seconds }, () => [
    box('moof'),
    box('mdat', weight - 8),
  ])
  return new Response(new Blob([box('moov'), ...fragments.flat(), box('moof')]))
}

class Buffer extends EventTarget {
  updating = false
  timestampOffset = 0
  #next = 0
  get buffered() {
    return video.buffered
  }
  appendBuffer(bytes: Uint8Array) {
    if (bytes.length === 8) this.#next = this.timestampOffset
    else {
      if ((until - from + 1) * weight > room)
        throw new DOMException('Full', 'QuotaExceededError')
      if (until === from) from = until = this.#next
      this.#next += 1
      until = Math.max(until, this.#next)
      most = Math.max(most, (until - from) * weight)
      readyState = 4
    }
    this.#updated()
  }
  remove(_: number, end: number) {
    from = Math.min(Math.max(from, end), until)
    this.#updated()
  }
  #updated() {
    this.updating = true
    queueMicrotask(() => {
      this.updating = false
      this.dispatchEvent(new Event('updateend'))
    })
  }
}
let ended: boolean
class Media extends EventTarget {
  static isTypeSupported = () => true
  readyState = 'open'
  duration = 0
  addSourceBuffer = () => new Buffer()
  endOfStream() {
    ended = true
  }
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.spyOn(console, 'warn').mockReturnValue(undefined)
  from = until = most = readyState = 0
  room = Infinity
  weight = 1000
  ended = false
  pieces = []
  gives = () => true
  video = document.createElement('video')
  Object.defineProperties(video, {
    currentTime: { writable: true, value: 0 },
    readyState: { get: () => readyState },
    buffered: {
      get: () => ({
        length: until > from ? 1 : 0,
        start: () => from,
        end: () => until,
      }),
    },
  })
  vi.stubGlobal('MediaSource', Media)
  vi.spyOn(URL, 'createObjectURL').mockImplementation((media) => {
    queueMicrotask(() =>
      (media as unknown as Media).dispatchEvent(new Event('sourceopen')),
    )
    return 'blob:film'
  })
  vi.stubGlobal('fetch', async (url: string) => {
    const { pathname, searchParams } = new URL(url)
    const at = Number(searchParams.get('t'))
    pieces.push(`${pathname.split('/')[1]} ${at}`)
    return gives(url) ? piece(at) : new Response(null, { status: 503 })
  })
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  trouble.mockClear()
})

const about = {
  download: 'D',
  url: 'https://converter.example/{audio}/{quality}.{format}',
  duration: LENGTH,
  // As Real-Debrid writes them.
  audio: [
    { track: 'eng1', language: 'eng' },
    { track: 'ger1', language: 'ger' },
    { track: 'por1', language: 'por' },
  ],
}
const trouble = vi.fn<Troubles>()
const passes = (ms: number) => vi.advanceTimersByTimeAsync(ms)
async function started(languages: string[], at = 0) {
  const film = convertedFilm(about, { languages, trouble })!
  const lost = vi.fn<(reason: string) => void>()
  film.start(video, at * 1000, lost)
  await passes(0)
  // The player puts it at its place once it knows the film.
  video.currentTime = at
  await passes(1000)
  return { film, lost, voices: film.voices }
}
/** The film goes on for so many seconds. */
async function plays(seconds: number) {
  for (let each = 0; each < seconds; each++) {
    if (video.currentTime + 1 <= until) video.currentTime += 1
    await passes(1000)
  }
}
async function seeks(to: number) {
  video.currentTime = to
  video.dispatchEvent(new Event('seeking'))
  await passes(1000)
}

test('it starts in the first language asked that it has, by the names the site uses', async () => {
  const { voices } = await started(['ja', 'de'])
  expect(pieces[0]).toBe('ger1 0')
  expect(voices.names).toEqual(['Inglês', 'Alemão', 'Português'])
  expect([voices.on(), voices.language()]).toEqual([1, 'de'])
  expect(
    convertedFilm(about, { languages: ['pt-BR'], trouble })!.voices.on(),
  ).toBe(2)
  expect(
    convertedFilm(about, { languages: ['ja'], trouble })!.voices.on(),
  ).toBe(0)
})

test('the pieces join with no gap, from the place to the end', async () => {
  const { lost } = await started(['en'], 100.4)
  expect(pieces.slice(0, 2)).toEqual(['eng1 100', 'eng1 130'])
  await plays(310)
  expect(until).toBe(LENGTH)
  expect(video.currentTime).toBeGreaterThan(395)
  expect(pieces.at(-1)).toBe('eng1 370')
  expect(ended).toBe(true)
  expect(lost).not.toHaveBeenCalled()
  expect(trouble).not.toHaveBeenCalled()
})

test('a heavy film stays under what an old Chromecast holds, and goes on', async () => {
  weight = MB
  await started(['en'])
  await plays(120)
  expect(most).toBeLessThan(28 * MB)
  expect(video.currentTime).toBeGreaterThan(115)
  // Paused, it takes no more.
  const before = until
  await passes(60_000)
  expect(until - before).toBeLessThan(28)
  expect(until - video.currentTime).toBeLessThan(28)
})

test('a browser that holds less than that still plays', async () => {
  weight = MB
  room = 14 * MB
  const { lost } = await started(['en'])
  await plays(60)
  expect(video.currentTime).toBeGreaterThan(50)
  expect(lost).not.toHaveBeenCalled()
})

test('a jump asks for the film from there, unless it is held or about to come', async () => {
  await started(['en'])
  const { length } = pieces
  await seeks(20)
  expect(pieces).toHaveLength(length)
  await seeks(300.7)
  expect(pieces[length]).toBe('eng1 300')
  expect([from <= 300.7, until > 300.7]).toEqual([true, true])
  await seeks(40)
  expect(pieces).toContain('eng1 40')
  expect(from).toBe(40)
})

test('another language goes on from the same place', async () => {
  const { voices } = await started(['en'])
  await plays(12)
  pieces = []
  voices.hear(1)
  await passes(1000)
  expect(pieces[0]).toBe('ger1 12')
  expect(voices.language()).toBe('de')
})

test('a language that does not come gives the one before back', async () => {
  const { voices, lost } = await started(['en'])
  gives = (url) => !url.includes('ger1')
  const applied = vi.fn<(ok: boolean) => void>()
  voices.hear(1, applied)
  expect(voices.on()).toBe(0)
  await passes(30_000)
  expect(applied).toHaveBeenCalledWith(false)
  expect(voices.on()).toBe(0)
  expect(pieces.at(-1)).toMatch(/^eng1/)
  expect(until).toBeGreaterThan(0)
  expect(lost).not.toHaveBeenCalled()
})

test('a converter that gives nothing is over in 20 seconds, and one that fails once is asked again', async () => {
  const send = fetch
  let first = true
  vi.stubGlobal('fetch', async (url: string) => {
    if (!first) return send(url)
    first = false
    return new Response(null)
  })
  const { lost } = await started(['en'])
  await passes(5000)
  expect(until).toBeGreaterThan(0)
  expect(lost).not.toHaveBeenCalled()

  gives = () => false
  const other = await started(['de'], 200)
  await passes(20_000)
  expect(other.lost.mock.calls).toEqual([['media_error']])
  expect(trouble.mock.lastCall).toEqual(['converted_film', { reason: 'error' }])
})

test('the server hears once whether the converter gave film, and nothing of a refusal or of a film she left (#4917)', async () => {
  const told: boolean[] = []
  async function plays(leaves?: boolean) {
    const failures = new ConversionFailures()
    failures.heard('D', (gave) => told.push(gave))
    readyState = from = until = 0
    const film = convertedFilm(about, { languages: ['en'], trouble, failures })!
    film.start(video, 0, () => undefined)
    if (leaves) film.stop()
    await passes(20_000)
    film.stop()
  }
  await plays()
  expect(told).toEqual([true])
  gives = () => false
  await plays()
  expect(told).toEqual([true, false])
  await plays(true)
  vi.stubGlobal('fetch', async () => new Response(null, { status: 403 }))
  await plays()
  expect(told).toEqual([true, false])
})

test('once stopped it asks for nothing more', async () => {
  const { film } = await started(['en'])
  film.stop()
  const { length } = pieces
  video.currentTime = 200
  video.dispatchEvent(new Event('seeking'))
  await passes(60_000)
  expect(pieces).toHaveLength(length)
})

test('a piece that is cut counts as trouble only when it brought nothing', async () => {
  const cut = (brought: Uint8Array<ArrayBuffer>[]) =>
    new Response(
      new ReadableStream({
        start: (to) => brought.forEach((bytes) => to.enqueue(bytes)),
        pull: (to) => to.error(new TypeError('network')),
      }),
    )
  const answers = [
    cut([box('moov'), box('moof'), box('mdat', weight - 8), box('moof')]),
    cut([]),
  ]
  vi.stubGlobal('fetch', async () => answers.shift() ?? piece(1))
  await started(['en'])
  await passes(5000)
  expect(trouble.mock.calls).toEqual([['first_byte', { reason: 'type_error' }]])
})

test.each([
  ['the connection drops', () => Promise.reject(new TypeError('network'))],
  [
    'nothing comes in time',
    (signal: AbortSignal) =>
      new Promise<never>((_done, fails) => {
        signal.addEventListener('abort', () => fails(signal.reason as Error))
      }),
  ],
])('a film that ends because %s is not a broken one', async (_, gone) => {
  vi.stubGlobal('fetch', (_url: string, { signal }: RequestInit) =>
    gone(signal!),
  )
  const { lost } = await started(['en'])
  await passes(60_000)
  expect(lost.mock.calls).toEqual([['media_stalled']])
})

test.each([20_000, 8000])(
  'a silent first read can recover in the same %i ms opening without losing the voice or position',
  async (budget) => {
    const send = fetch
    const requests: string[] = []
    let stopped = false
    vi.stubGlobal('fetch', async (url: string, { signal }: RequestInit) => {
      requests.push(url)
      if (requests.length > 1) return send(url)
      return new Response(
        new ReadableStream({
          start(controller) {
            signal!.addEventListener('abort', () => {
              stopped = true
              controller.error(signal!.reason)
            })
          },
        }),
      )
    })
    const lost = vi.fn<() => void>()
    const film = convertedFilm(about, {
      languages: ['de'],
      trouble,
      patience: () => budget,
    })!
    film.start(video, 40_500, lost)
    video.currentTime = 40.5
    await passes(budget - 1)
    expect(stopped).toBe(true)
    expect(requests[1]).toBe(requests[0])
    expect(pieces[0]).toBe('ger1 40')
    expect(until).toBeGreaterThan(40.5)
    expect(video.currentTime).toBe(40.5)
    expect(trouble.mock.calls).toEqual([
      ['first_byte', { reason: 'no_answer' }],
    ])
    expect(lost).not.toHaveBeenCalled()
    film.stop()
  },
)

test('a partial MP4 header keeps the connection for the rest of the opening', async () => {
  let body!: ReadableStreamDefaultController<Uint8Array>
  const response = new Response(
    new ReadableStream<Uint8Array>({
      start(controller) {
        body = controller
        body.enqueue(box('moov').slice(0, 4))
      },
    }),
  )
  const read = vi.fn<(url: string, init: RequestInit) => Promise<Response>>(
    async (_url, { signal }) => {
      signal!.addEventListener('abort', () => body.error(signal!.reason))
      return response
    },
  )
  vi.stubGlobal('fetch', read)
  const lost = vi.fn<() => void>()
  const film = convertedFilm(about, {
    languages: ['en'],
    trouble,
    patience: () => 8000,
  })!
  film.start(video, 0, lost)
  await passes(6000)
  body.enqueue(box('moov').slice(4))
  body.enqueue(box('moof'))
  body.enqueue(box('mdat', weight - 8))
  await passes(0)
  expect(until).toBe(1)
  expect(read).toHaveBeenCalledOnce()
  expect(trouble).not.toHaveBeenCalled()
  expect(lost).not.toHaveBeenCalled()
  film.stop()
})

test('a converter that says nothing is told apart from one that refuses (#4173)', async () => {
  vi.stubGlobal(
    'fetch',
    (_: string, { signal }: RequestInit) =>
      new Promise((_done, fails) => {
        signal!.addEventListener('abort', () => fails(signal!.reason as Error))
      }),
  )
  await started(['en'])
  await passes(20_000)
  expect(trouble.mock.calls[0]).toEqual(['first_byte', { reason: 'no_answer' }])
})

test('a truncated fragment is not requested again on rollback to the same second', async () => {
  const { film, voices } = await started(['en'])
  const fetchPiece = fetch
  const truncated = vi.fn<() => Promise<Response>>(
    async () => new Response(new Blob([box('moov'), box('moof')])),
  )
  vi.stubGlobal('fetch', (url: string) =>
    url.includes('ger1') ? truncated() : fetchPiece(url),
  )
  voices.hear(1)
  await passes(8000)
  expect(trouble).toHaveBeenCalledWith('fragment', { reason: 'empty' })
  const count = truncated.mock.calls.length
  const applied = vi.fn<(ok: boolean) => void>()
  voices.hear(1, applied)
  await passes(8000)
  expect(applied).toHaveBeenCalledWith(false)
  expect(truncated).toHaveBeenCalledTimes(count)
  await plays(2)
  voices.hear(1)
  await passes(100)
  expect(truncated.mock.calls.length).toBeGreaterThan(count)
  film.stop()
})

test('a decoder error belongs to the visible second, not the next piece already buffering', async () => {
  const { film, lost } = await started(['en'], 40)
  Object.defineProperty(video, 'error', {
    value: { code: 3, message: about.url },
  })
  video.dispatchEvent(new Event('error'))
  film.stop()
  expect(trouble).toHaveBeenCalledExactlyOnceWith('playback', {
    reason: 'media_decoding',
  })
  const count = pieces.length
  film.start(video, 40000, lost)
  await passes(1000)
  expect(pieces).toHaveLength(count)
  expect(lost).toHaveBeenCalledOnce()
  film.stop()
})

test('an invalid box reports only the fragment stage and cannot replay on the same receiver', async () => {
  const invalid = vi.fn<() => Promise<Response>>(
    async () => new Response(new Uint8Array(8)),
  )
  vi.stubGlobal('fetch', invalid)
  const { film, lost } = await started(['en'])
  expect(trouble).toHaveBeenCalledWith('fragment', { reason: 'media_error' })
  film.stop()
  film.start(video, 0, lost)
  await passes(100)
  expect(invalid).toHaveBeenCalledOnce()
  expect(lost).toHaveBeenCalledTimes(2)
  film.stop()
})

test('the last empty retry starts earlier, keeping the requested voice and fractional resume point', async () => {
  const send = fetch
  const requests: string[] = []
  vi.stubGlobal('fetch', async (url: string) => {
    const address = new URL(url)
    requests.push(address.pathname + address.search)
    return url.endsWith('?t=2') ? new Response(null) : send(url)
  })
  const { lost, film } = await started(['de'], 2.75)
  await passes(6000)
  expect(requests.slice(0, 4)).toEqual([
    '/ger1/full.mp4?t=2',
    '/ger1/full.mp4?t=2',
    '/ger1/full.mp4?t=2',
    '/ger1/full.mp4?t=0',
  ])
  expect(video.currentTime).toBe(2.75)
  await plays(2)
  expect(video.currentTime).toBe(4.75)
  expect(lost).not.toHaveBeenCalled()
  film.stop()
})

test('a refused resume does not retry at the same or an earlier point', async () => {
  gives = () => false
  const { lost } = await started(['de'], 60)
  await passes(8000)
  expect(pieces).toEqual(['ger1 60'])
  expect(lost).toHaveBeenCalledOnce()
  expect(trouble).toHaveBeenCalledWith('first_byte', { status: 503 })
})

test('the earlier fragment alone cannot confirm a voice or extend a shortened receiver deadline', async () => {
  const works = vi.fn<() => void>()
  const lost = vi.fn<() => void>()
  const film = convertedFilm(about, {
    languages: ['de'],
    trouble,
    works,
    patience: () => 8000,
  })!
  vi.stubGlobal('fetch', async (url: string, { signal }: RequestInit) => {
    if (url.endsWith('?t=10')) return new Response(null)
    return new Response(
      new ReadableStream({
        start(controller) {
          for (const bytes of [
            box('moov'),
            box('moof'),
            box('mdat', weight - 8),
            box('moof'),
          ])
            controller.enqueue(bytes)
          signal!.addEventListener('abort', () =>
            controller.error(new TypeError('closed')),
          )
        },
      }),
    )
  })
  film.start(video, 10_500, lost)
  video.currentTime = 10.5
  await passes(7000)
  expect(from).toBe(7)
  expect(works).not.toHaveBeenCalled()
  expect(lost).not.toHaveBeenCalled()
  await passes(1000)
  expect(lost).toHaveBeenCalledOnce()
  film.stop()
})

test('a receiver cannot treat a restricted last piece as the end and reopen it', async () => {
  let requests = 0
  vi.stubGlobal('fetch', async () =>
    ++requests === 1 ? piece(366) : new Response(null, { status: 451 }),
  )
  const { film, lost } = await started(['de'], 366)
  expect(trouble).toHaveBeenCalledWith('first_byte', { status: 451 })
  expect(lost).toHaveBeenCalledOnce()
  film.stop()
  film.start(video, 0, lost)
  await passes(1000)
  expect(requests).toBe(2)
  film.stop()
})

test('once it ends, the next file of the same element is read by the browser', async () => {
  Object.assign(HTMLMediaElement, { NETWORK_IDLE: 1 })
  Object.defineProperty(video, 'networkState', { value: 1 })
  gives = () => false
  const { film } = await started(['pt'])
  expect(readingRests(video)).toBe(false)
  film.stop()
  expect(readingRests(video)).toBe(true)
})

/** This DOM opens any address at once. */
const opensNothing = () =>
  Object.defineProperty(video, 'src', {
    set(url: string) {
      video.setAttribute('src', url)
    },
  })

// One <video> holds the film and the file that opens (#4839).
test('a file that does not decode leaves nothing against the converted film it replaced, which comes back at its place', async () => {
  opensNothing()
  const player = new VideoPlayer(video, document.createElement('p'))
  Object.defineProperty(video, 'videoWidth', { value: 1920 })
  const film = convertedFilm(about, { languages: ['de'], trouble })!
  async function opens() {
    from = until = readyState = 0
    const opened = player.open('film', 40_500, film)
    await passes(0)
    video.dispatchEvent(new Event('loadedmetadata'))
    await passes(1000)
    video.dispatchEvent(new Event('canplay'))
    return opened
  }
  expect(await opens()).toBeUndefined()
  const picked = player.open('https://debrid.example/other', 40_500)
  Object.defineProperty(video, 'error', {
    configurable: true,
    value: { code: 3 },
  })
  video.dispatchEvent(new Event('error'))
  expect(await picked).toBe('media_decoding')
  Object.defineProperty(video, 'error', { value: null })
  pieces = []
  expect(await opens()).toBeUndefined()
  expect(pieces[0]).toBe('ger1 40')
  expect(video.currentTime).toBe(40.5)
  expect(film.voices.language()).toBe('de')
  expect(trouble).not.toHaveBeenCalled()
  player.close()
})

test('a converted film says that the connection dropped, also when it is asked again at that place', async () => {
  vi.stubGlobal('fetch', async () => {
    throw new TypeError('network')
  })
  const { film, lost } = await started(['en'], 40)
  await passes(20_000)
  film.stop()
  film.start(video, 40_000, lost)
  await passes(100)
  expect(lost.mock.calls).toEqual([['media_stalled'], ['media_stalled']])
  film.stop()
})

test('a converter that answers a refusal after a cut piece is no dropped connection', async () => {
  const answers = [
    () => Promise.reject(new TypeError('network')),
    async () => new Response(null, { status: 503 }),
  ]
  vi.stubGlobal('fetch', async () => answers.shift()!())
  const { lost } = await started(['en'], 40)
  await passes(5000)
  expect(lost.mock.calls).toEqual([['media_error']])
})

// A picked quality converts as many files as it takes (#4669).
test('each conversion of a picked quality is stopped before the next one begins', async () => {
  let now = 0
  let largest = 0
  const answered: string[] = []
  vi.stubGlobal('fetch', async (url: string, { signal }: RequestInit) => {
    answered.push(new URL(url).hostname)
    largest = Math.max(largest, ++now)
    return new Promise<Response>((_, fail) =>
      signal!.addEventListener('abort', () => {
        now -= 1
        fail(new DOMException('', 'AbortError'))
      }),
    )
  })
  const ids = ['a', 'b', 'c', 'd', 'e']
  const sources = titleSources(
    async (action, body) => {
      if (action === 'conversao') {
        const { download } = body as { download: string }
        const url = `https://${download}.example/{audio}/{quality}.{format}`
        return { status: 200, body: { ...about, url } }
      }
      if (action !== 'resolver') return { status: 204, body: null }
      const { failedFiles } = body as { failedFiles: string[] }
      const fileId = ids.find((id) => !failedFiles.includes(id))
      if (!fileId) return { status: 404, body: { error: 'no_source' } }
      const detail = { next: 1, fileId, resolution: 720, codec: 'HEVC' }
      return {
        status: 200,
        body: {
          url: fileId,
          fileId,
          next: 1,
          download: fileId,
          sourceDetails: [detail],
        },
      }
    },
    {
      audio: 'de',
      fallback: 'en',
      capabilities: CAST_CAPABILITIES,
      held: { quality: 720, failed: [], search: new QualitySearch() },
    },
    async () => convertedFilm,
    castPlays,
  )
  opensNothing()
  const player = new VideoPlayer(video, document.createElement('p'))
  const waits: number[] = []
  for (;;) {
    const file = await sources.next()
    if ('error' in file) break
    const began = Date.now()
    const opened = player.open(file.url, 0, file.film)
    await passes(20_000)
    expect(await opened).toBe('media_stalled')
    waits.push(now)
    expect(Date.now() - began).toBe(20_000)
  }
  expect([...new Set(answered)]).toEqual(ids.map((id) => id + '.example'))
  expect(largest).toBe(1)
  expect(waits).toEqual(ids.map(() => 0))
  player.close()
})

test.each([
  [1080, 'de', { url: 'a', detail: { resolution: 1080 } }],
  [1080, 'pt-BR', { error: 'no_source' }],
  [2160, 'pt-BR', { error: 'no_source' }],
] as const)(
  // The nearest height plays there, and never another voice (#5985).
  'a receiver recovering a 4K episode answers %i in %s by its voice',
  async (resolution, language, expected) => {
    const detail = { next: 1, resolution, fileId: 'a', audio: [language] }
    const sources = titleSources(
      async () => ({
        status: 200,
        body: {
          ...detail,
          originalAudio: ['de'],
          url: 'a',
          sourceDetails: [detail],
        },
      }),
      {
        season: 1,
        episode: 5,
        audio: 'de',
        fallback: 'en',
        capabilities: CAST_CAPABILITIES,
        held: { quality: 2160, failed: [], search: new QualitySearch() },
      },
    )
    expect(await sources.next()).toMatchObject(expected)
  },
)

test('automatic original-only episodes skip eight dubs and play the next original without subtitles', async () => {
  let next = 0
  const sources = titleSources(
    async (action) => {
      if (action !== 'resolver') return { status: 204, body: null }
      next++
      if (next > 9) return { status: 404, body: { error: 'no_source' } }
      const detail = {
        next,
        resolution: 1080,
        fileId: String(next),
        audio: [next === 9 ? 'ja' : 'pt-BR'],
      }
      return {
        status: 200,
        body: {
          ...detail,
          url: String(next),
          originalAudio: ['ja'],
          sourceDetails: [detail],
        },
      }
    },
    {
      episode: 5,
      audio: 'original',
      acceptedAudio: ['original'],
      fallback: 'en',
      capabilities: CAST_CAPABILITIES,
    },
  )
  expect(await sources.next()).toMatchObject({ audio: 'ja', url: '9' })
})

test('automatic episodes can use the fourth distinct conversion route', async () => {
  let next = 0
  const sources = titleSources(
    async (action) => {
      if (action === 'conversao')
        return next === 4
          ? { status: 200, body: about }
          : { status: 404, body: {} }
      if (action !== 'resolver') return { status: 204, body: null }
      if (++next > 4) return { status: 404, body: { error: 'no_source' } }
      const detail = {
        next,
        resolution: 1080,
        fileId: String(next),
        audio: ['pt-BR', 'de'],
      }
      return {
        status: 200,
        body: {
          ...detail,
          url: String(next),
          download: 'download' + next,
          originalAudio: ['de'],
          sourceDetails: [detail],
        },
      }
    },
    {
      episode: 5,
      audio: 'original',
      acceptedAudio: ['original'],
      fallback: 'en',
      capabilities: CAST_CAPABILITIES,
    },
    async () => convertedFilm,
  )
  const file = await sources.next()
  expect('film' in file && file.film?.voices.language()).toBe('de')
})

test('the receiver skips a lower resolution and selects the held second original on a multilingual copy', async () => {
  const sources = titleSources(
    async (action, body) => {
      if (action === 'conversao') return { status: 200, body: about }
      if (action !== 'resolver') return { status: 204, body: null }
      const failed = (body as { failedFiles: string[] }).failedFiles
      const fileId = failed.length ? 'b' : 'a'
      const detail = {
        fileId,
        next: 1,
        resolution: failed.length ? 1080 : 720,
        audio: ['pt-BR', 'de'],
      }
      return {
        status: 200,
        body: {
          ...detail,
          url: fileId,
          download: 'D',
          originalAudio: ['en', 'de'],
          sourceDetails: [detail],
        },
      }
    },
    {
      episode: 5,
      audio: 'original',
      fallback: 'en',
      capabilities: CAST_CAPABILITIES,
      held: {
        quality: 1080,
        voice: 'de',
        failed: [],
        search: new QualitySearch(),
      },
    },
    async () => convertedFilm,
  )
  const file = await sources.next()
  expect('film' in file && file.film?.voices.language()).toBe('de')
})

// The file's own voices, as the converter reads them (#6140).
const DEVICES = [
  ['the TV page', { nativeContainers: ['mkv'] }],
  ['Chromecast', CAST_CAPABILITIES],
] satisfies [string, object][]
type Listed = {
  codec?: string
  /** What its name says. */
  says: string[]
  /** What the converter finds in it; without this it is not asked. */
  has?: string[]
  /** What the PC's Motor finds in it. */
  read?: string[]
  assumedAudio?: boolean
  resolution?: number
  /** Filmed in the cinema. */
  camera?: true
  /** The server lists it and does not give it. */
  gone?: boolean
}
/** A title with these files, all of which only play converted. */
function titleWith(
  files: Listed[],
  said: object,
  asked: { capabilities: object } & Record<string, unknown>,
  judged: 'plays' | 'convert' | 'ask' | typeof castPlays = 'convert',
) {
  const calls: { action: string; body: Record<string, unknown> }[] = []
  /** How long the converter had for the first film of each file. */
  const waits: (number | undefined)[] = []
  const sourceDetails = files.map(
    (
      { says, assumedAudio, camera, resolution = 1080, codec = 'HEVC' },
      index,
    ) => ({
      assumedAudio,
      camera,
      next: index + 1,
      fileId: String(index),
      resolution,
      codec,
      audio: says,
    }),
  )
  const sources = titleSources(
    async (action, sent) => {
      const body = sent as Record<string, unknown>
      calls.push({ action, body })
      if (action === 'conversao') {
        const audio = files[Number(body.download)]!.has!.map((language) => ({
          track: language + '1',
          language,
        }))
        return { status: 200, body: { ...about, audio } }
      }
      if (action !== 'resolver') return { status: 204, body: null }
      const failed = (body.failedFiles ?? []) as string[]
      const row = sourceDetails.find(
        ({ next, fileId }) =>
          next > (body.acceptedAudio ? 0 : Number(body.from)) &&
          !failed.includes(fileId) &&
          !files[Number(fileId)]!.gone,
      )
      if (!row) return { status: 404, body: { error: 'no_source' } }
      const { has, read } = files[Number(row.fileId)]!
      return {
        status: 200,
        body: {
          url: 'file' + row.fileId,
          castMedia: read && row.fileId,
          fileId: row.fileId,
          next: row.next,
          download: has && row.fileId,
          audio: row.audio,
          sourceDetails,
          ...said,
        },
      }
    },
    { audio: 'original', fallback: 'pt-BR', ...asked },
    async () => (of, options) => {
      if (!options.motor) waits.push(options.patience?.())
      return convertedFilm(of, options)
    },
    typeof judged === 'function' ? judged : () => judged,
    files.some(({ read }) => read)
      ? async (media) => {
          const audio = files[Number(media)]!.read!.map((language, index) => ({
            track: String(index),
            language,
          }))
          const info = { duration: LENGTH, audio }
          return audio.length ? { info, read: vi.fn<() => never>() } : undefined
        }
      : undefined,
  )
  const opened = async () => {
    const file = await sources.next()
    return 'error' in file
      ? file.error
      : [file.url, file.film?.voices.language()]
  }
  const told = () =>
    calls
      .filter(({ action, body }) => action === 'desfecho' && body.trouble)
      .map(({ body }) => [body.trouble, body.reason])
  const converted = () =>
    calls
      .filter(({ action }) => action === 'conversao')
      .map(({ body }) => body.download)
  return { opened, sources, told, converted, waits }
}
const RUSSIAN = { says: ['en'], has: ['rus', 'por'] }

describe.each(DEVICES)('on %s', (_, capabilities) => {
  const on = { capabilities }
  const inEnglish = { originalAudio: ['en'] }

  test('a converted file with only dubs cannot come back over its direct link', async () => {
    const file = { ...RUSSIAN, codec: 'H.264' }
    const { opened, told, converted } = titleWith([file], inEnglish, on, 'ask')
    expect(await opened()).toBe('conversion')
    expect(converted()).toEqual(['0'])
    expect(told()).toContainEqual(['source', 'voice_unavailable'])
  })

  test('with "Só estes", an episode passes a file whose voice nobody can name', async () => {
    const files = [
      { says: [], has: ['und'] },
      { says: ['en'], has: ['eng'] },
    ]
    const only = { ...on, episode: 5, acceptedAudio: ['original'] }
    const { opened, told } = titleWith(files, inEnglish, only)
    expect(await opened()).toEqual(['file1', 'en'])
    expect(told()).toContainEqual(['source', 'voice_unavailable'])
  })

  test.each([
    ['0', ['file0', 'en']],
    ['1', 'no_source'],
  ])(
    'a cinema recording opens only when it is the one picked before (%s)',
    async (preferredFile, opens) => {
      const { opened } = titleWith(
        [{ says: ['en'], has: ['eng'], camera: true }],
        inEnglish,
        { ...on, handPicked: true, preferredFile },
      )
      expect(await opened()).toEqual(opens)
    },
  )

  test('only the rejected file leaves the direct queue', async () => {
    const file = { ...RUSSIAN, codec: 'H.264' }
    const { opened } = titleWith(
      [file, { codec: 'H.264', says: ['en'], has: [] }],
      inEnglish,
      on,
      'ask',
    )
    expect(await opened()).toEqual(['file1', undefined])
  })

  test('a file with only dubs gives way to one with the original', async () => {
    const files = [RUSSIAN, { says: ['en'], has: ['rus', 'eng'] }]
    const { opened, told } = titleWith(files, inEnglish, on)
    expect(await opened()).toEqual(['file1', 'en'])
    expect(told()).toEqual([['source', 'voice_unavailable']])
    expect(await opened()).toBe('conversion')
  })

  test('with no original left, even her next language stays out', async () => {
    const files = [
      { says: [], has: ['rus'] },
      RUSSIAN,
      { says: ['en'], has: ['fre'] },
      { says: ['fr'], has: ['fre'] },
    ]
    const { opened, converted } = titleWith(files, inEnglish, on)
    expect(await opened()).toBe('conversion')
    expect(converted()).toEqual(['0', '1', '2', '3'])
  })

  test('files with only dubs do not count as a converter that is out', async () => {
    const files = [
      ...Array.from({ length: 3 }, () => RUSSIAN),
      { says: ['en'], has: ['eng'] },
    ]
    const { opened, waits } = titleWith(files, inEnglish, on)
    expect(await opened()).toEqual(['file3', 'en'])
    // Nor does the next one get less time.
    expect(waits).toEqual([undefined, undefined, undefined, undefined])
  })

  test.each([
    ['a film', {}],
    ['an episode', { episode: 'tt1' }],
  ])(
    'keeps looking for the original of %s past three dubs',
    async (_name, asked) => {
      const files = [
        { says: ['en'], has: ['fre'] },
        ...Array.from({ length: 4 }, () => RUSSIAN),
        { says: ['en'], has: ['eng'] },
      ]
      const { opened, converted } = titleWith(files, inEnglish, {
        ...on,
        ...asked,
      })
      expect(await opened()).toEqual(['file5', 'en'])
      expect(converted()).toHaveLength(6)
    },
  )

  test.each([
    ['any other language after it', {}],
    ['"Só estes"', { acceptedAudio: ['original'] }],
  ])(
    'the one voice with no language is the original its release promised, with %s',
    async (_name, asked) => {
      const files = [
        { says: ['en'], has: ['rus', 'und'] },
        { says: ['en'], has: ['eng'] },
      ]
      const { opened } = titleWith(files, inEnglish, { ...on, ...asked })
      expect(await opened()).toEqual(['file0', 'en'])
    },
  )

  test('a language that the list only assumed promises nothing', async () => {
    const files = [{ says: ['en'], has: ['rus', 'und'], assumedAudio: true }]
    const { opened } = titleWith(files, inEnglish, on)
    expect(await opened()).toBe('conversion')
  })

  test('in a quality she picked, a file with only dubs plays', async () => {
    const held = { quality: 1080, failed: [], search: new QualitySearch() }
    const files = [RUSSIAN, { says: ['en'], has: ['eng'] }]
    const { opened } = titleWith(files, inEnglish, { ...on, held })
    expect(await opened()).toEqual(['file0', 'pt'])
  })

  test.each([
    ['the recording she picked', { handPicked: true, preferredFile: '0' }],
    ['any language, when she took it', { avoidAudio: 'original' }],
  ])('%s plays as it is', async (_name, asked) => {
    const files = [RUSSIAN, { says: ['en'], has: ['eng'] }]
    const { opened } = titleWith(files, inEnglish, { ...on, ...asked })
    expect(await opened()).toEqual(['file0', 'pt'])
  })

  test('with "Só estes", a file with none of hers does not play', async () => {
    const only = { ...on, acceptedAudio: ['original', 'de'] }
    const { opened } = titleWith([RUSSIAN], inEnglish, only)
    expect(await opened()).toBe('conversion')
  })

  test('with "Só estes", files refused for their voices do not count as a converter that is out', async () => {
    const files = [
      ...Array.from({ length: 3 }, () => ({ says: ['en'], has: ['rus'] })),
      { says: ['en'], has: ['eng'] },
    ]
    const only = { ...on, acceptedAudio: ['original'] }
    const { opened, waits } = titleWith(files, inEnglish, only)
    expect(await opened()).toEqual(['file3', 'en'])
    expect(waits).toEqual([undefined, undefined, undefined, undefined])
  })

  test('of several voices with no language nobody knows which it is, and the file waits', async () => {
    const files = [
      { says: ['en'], has: ['rus', 'und', 'und'] },
      { says: ['en'], has: ['rus', 'eng'] },
    ]
    const { opened } = titleWith(files, inEnglish, on)
    expect(await opened()).toEqual(['file1', 'en'])
    expect(await opened()).toBe('conversion')
  })

  test.each([false, true])(
    'a known dub beside unnamed tracks yields to the original without a listing (only %s)',
    async (only) => {
      const files = [
        { says: [], has: ['rus', 'und', 'und'] },
        { says: ['en'], has: ['eng'] },
      ]
      const { opened } = titleWith(files, inEnglish, {
        ...on,
        acceptedAudio: only ? ['original'] : undefined,
      })
      expect(await opened()).toEqual(['file1', 'en'])
      expect(await opened()).toBe('conversion')
    },
  )

  test('with "Só estes", a file that would start in another language does not play', async () => {
    const files = [{ says: ['en'], has: ['rus', 'und', 'und'] }]
    const only = { ...on, acceptedAudio: ['original'] }
    const { opened } = titleWith(files, inEnglish, only)
    expect(await opened()).toBe('conversion')
  })

  test('who asked for Portuguese hears it in the first file that has it', async () => {
    const files = [RUSSIAN, { says: ['en'], has: ['eng'] }]
    const asked = { ...on, audio: 'pt-BR', fallback: 'original' }
    const { opened } = titleWith(files, inEnglish, asked)
    expect(await opened()).toEqual(['file0', 'pt'])
  })

  test('her other accepted languages do not replace the original', async () => {
    const files = ['fre', 'ger'].map((dub) => ({ says: ['en'], has: [dub] }))
    const only = { ...on, acceptedAudio: ['original', 'de', 'fr'] }
    const { opened } = titleWith(files, inEnglish, only)
    expect(await opened()).toBe('conversion')
  })

  test('of the files left, one whose voices name no language plays before a known dub', async () => {
    const files = [RUSSIAN, { says: ['en'], has: ['und', 'und'] }]
    const { opened } = titleWith(files, inEnglish, on)
    expect(await opened()).toEqual(['file1', ''])
    expect(await opened()).toBe('conversion')
  })

  test.each([
    ['that all say another language', ['rus'], 'conversion', []],
    ['of which one says none', ['rus', 'und', 'und'], 'conversion', ['0']],
  ])(
    'with "Só estes", after the Motor refused a file for its voices, %s, the converter',
    async (_name, voices, error, asked) => {
      const files = [{ says: ['en'], read: voices, has: voices }]
      const only = { ...on, acceptedAudio: ['original'] }
      const { sources, converted } = titleWith(files, inEnglish, only)
      expect(await sources.next()).toMatchObject({
        error,
        conversionMessage: expect.stringContaining(
          'não tem o idioma',
        ) as string,
      })
      expect(converted()).toEqual(asked)
    },
  )

  test('a file the Motor refused still plays in a voice she picks by hand', async () => {
    const files = [{ says: ['en'], read: ['rus'], has: ['rus'] }]
    const only = { ...on, acceptedAudio: ['original'] }
    const { sources } = titleWith(files, inEnglish, only)
    await sources.next()
    const row = { next: 1, fileId: '0', resolution: 1080, audio: ['en'] }
    const file = await sources.pick(row, 'ru', new AbortController())
    expect(file).toMatchObject({ url: 'file0' })
  })

  test('files the Motor refused do not count as a converter that is out', async () => {
    const files = [
      ...Array.from({ length: 3 }, () => ({
        says: ['en'],
        read: ['rus'],
        has: ['rus'],
      })),
      { says: ['en'], has: ['eng'] },
    ]
    const only = { ...on, acceptedAudio: ['original'] }
    const { opened, converted } = titleWith(files, inEnglish, only)
    expect(await opened()).toEqual(['file3', 'en'])
    expect(converted()).toEqual(['3'])
  })

  test('with "Só estes", a file without the voice it promised is converted for another of hers', async () => {
    const files = [{ says: ['pt'], read: ['rus', 'ger'], has: ['rus', 'ger'] }]
    const only = { ...on, audio: 'pt-BR', acceptedAudio: ['pt-BR', 'de'] }
    const { opened } = titleWith(files, inEnglish, only)
    expect(await opened()).toEqual(['file0', 'de'])
  })

  test.each([
    ['says no voice', { says: [] }],
    [
      'has a voice that the list only assumed',
      { says: ['fr'], assumedAudio: true },
    ],
  ])('a dub gives way to a file that %s', async (_name, other) => {
    const files = [RUSSIAN, { ...other, has: ['eng'] }]
    const { opened } = titleWith(files, inEnglish, on)
    expect(await opened()).toEqual(['file1', 'en'])
  })

  test.each([
    ['the debrid refuses', {}, { restricted: new Set(['1']) }],
    ['is above her quality', { resolution: 2160 }, { maxResolution: 1080 }],
  ])(
    'a dub stays out when the other file is one that %s',
    async (_name, other, asked) => {
      const files = [
        RUSSIAN,
        { says: ['en'], has: ['eng'], ...other },
        { says: ['fr'], has: ['fre'] },
      ]
      const { opened, told } = titleWith(files, inEnglish, { ...on, ...asked })
      expect(await opened()).toBe('conversion')
      expect(told()).toContainEqual(['source', 'voice_unavailable'])
    },
  )

  test('with "Só estes", a guess is not taken for the original', async () => {
    const said = { originalAudio: [], guessedOriginal: ['en'] }
    const only = { ...on, acceptedAudio: ['original', 'pt'] }
    const files = [{ says: [], has: ['eng', 'por'] }]
    const { opened } = titleWith(files, said, only)
    expect(await opened()).toEqual(['file0', 'pt'])
  })

  test.each([
    [['en'], 'en', 'country'],
    [[], 'pt', 'nothing'],
  ])(
    'with no known original and %j spoken in its country, %s starts',
    async (guessedOriginal, language, reason) => {
      const said = { originalAudio: [], guessedOriginal }
      const files = [{ says: [], has: ['rus', 'por', 'eng'] }]
      const { opened, told } = titleWith(files, said, on)
      expect(await opened()).toEqual(['file0', language])
      expect(told()).toEqual([['original_unknown', reason]])
    },
  )

  test.each([
    [['hin', 'eng'], 'hi'],
    [['rus', 'hin', 'eng'], 'en'],
  ])(
    'of %j, in a country of English and Hindi, %s starts',
    async (has, language) => {
      const said = { originalAudio: [], guessedOriginal: ['en', 'hi'] }
      const { opened } = titleWith([{ says: [], has }], said, on)
      expect(await opened()).toEqual(['file0', language])
    },
  )

  test('a guess leaves no file aside, and a known original reports nothing', async () => {
    const said = { originalAudio: [], guessedOriginal: ['en'] }
    const files = [RUSSIAN, { says: [], has: ['eng'] }]
    const { opened, converted } = titleWith(files, said, on)
    expect(await opened()).toEqual(['file0', 'pt'])
    expect(converted()).toEqual(['0'])
    const known = titleWith([files[1]!], inEnglish, on)
    await known.opened()
    expect(known.told()).toEqual([])
  })
})

test('without "Só estes", a file the Motor refused still plays converted', async () => {
  const files = [{ says: ['pt'], read: ['rus'], has: ['rus'] }]
  const [, capabilities] = DEVICES[0]!
  const asked = { capabilities, audio: 'pt-BR', fallback: 'en' }
  const { opened } = titleWith(files, {}, asked, 'plays')
  // As it is, and then the version of the converter.
  expect(await opened()).toEqual(['file0', undefined])
  expect(await opened()).toEqual(['file0', 'ru'])
})

test('a file the Motor reads with only dubs gives way and stays out', async () => {
  const voices: Record<string, string[]> = { a: ['ru', 'pt'], b: ['ru', 'en'] }
  const sourceDetails = Object.keys(voices).map((fileId, index) => ({
    next: index + 1,
    fileId,
    resolution: 1080,
    audio: ['en'],
  }))
  const sources = titleSources(
    async (action, sent) => {
      if (action !== 'resolver') return { status: 204, body: null }
      const row = sourceDetails[(sent as { from: number }).from]
      if (!row) return { status: 404, body: { error: 'no_source' } }
      const { next, fileId } = row
      const said = { url: fileId, castMedia: fileId, originalAudio: ['en'] }
      return { status: 200, body: { ...said, next, fileId, sourceDetails } }
    },
    { audio: 'original', fallback: 'pt-BR', capabilities: CAST_CAPABILITIES },
    async () => convertedFilm,
    () => 'convert',
    async (media) => ({
      info: {
        duration: LENGTH,
        audio: voices[media]!.map((language, index) => ({
          track: String(index),
          language,
        })),
      },
      read: vi.fn<() => never>(),
    }),
  )
  const first = await sources.next()
  if ('error' in first) throw new Error(first.error)
  expect([first.url, first.film?.voices.language()]).toEqual(['b', 'en'])
  expect(await sources.next()).toMatchObject({ error: 'no_source' })
})

describe("on Chromecast, through the PC's Motor", () => {
  const cast = { capabilities: CAST_CAPABILITIES }
  const inEnglish = { originalAudio: ['en'] }
  const says = ['en']

  test.each([
    [false, false],
    [false, true],
    [true, false],
    [true, true],
  ])(
    'a rejected H.264 file never returns directly (only %s, Motor %s)',
    async (only, motor) => {
      const asked = { ...cast, acceptedAudio: only ? ['original'] : undefined }
      const file = {
        ...RUSSIAN,
        codec: 'H.264',
        read: motor ? RUSSIAN.has : undefined,
      }
      const next = { says, has: ['eng'], codec: 'HEVC' }
      const alone = titleWith([file], inEnglish, asked, castPlays)
      expect(await alone.opened()).toBe(
        motor && !only ? 'no_source' : 'conversion',
      )
      const pair = titleWith([file, next], inEnglish, asked, castPlays)
      expect(await pair.opened()).toEqual(['file1', 'en'])
      expect(await pair.opened()).toBe('conversion')
    },
  )

  test('the one voice with no language is the original its release promised', async () => {
    const files = [
      { says, read: ['rus', 'und'] },
      { says, read: ['rus', 'eng'] },
    ]
    const { opened } = titleWith(files, inEnglish, cast)
    expect(await opened()).toEqual(['file0', 'en'])
  })

  test('of several with no language nobody knows which it is, and the file waits', async () => {
    const files = [
      { says, read: ['rus', 'und', 'und'] },
      { says, read: ['rus', 'eng'] },
    ]
    const { opened } = titleWith(files, inEnglish, cast)
    expect(await opened()).toEqual(['file1', 'en'])
    expect(await opened()).toBe('no_source')
  })

  test.each([
    ['any other language after it', {}],
    ['"Só estes"', { acceptedAudio: ['original'] }],
  ])(
    'files with only dubs leave the next one its turn, with %s',
    async (_name, asked) => {
      const files = [
        ...Array.from({ length: 3 }, () => ({ says, read: ['rus'] })),
        { says, read: ['eng'] },
      ]
      const { opened } = titleWith(files, inEnglish, { ...cast, ...asked })
      expect(await opened()).toEqual(['file3', 'en'])
    },
  )

  test('when the Motor fails, a converted dub stays out too', async () => {
    const files = ['rus', 'fre'].map((dub) => ({ says, read: [], has: [dub] }))
    const { opened } = titleWith(files, inEnglish, cast)
    expect(await opened()).toBe('conversion')
  })

  test('a dub does not send a converter that is out of work more files', async () => {
    const files = [
      { says, read: [], has: ['rus'] },
      ...Array.from({ length: 5 }, () => ({ says, read: [], has: [] })),
    ]
    const { opened, converted } = titleWith(files, inEnglish, cast)
    expect(await opened()).toBe('conversion')
    expect(converted()).toEqual(['0', '1', '2', '3'])
  })

  test.each([
    ['the server does not give', []],
    ['is a dub too', [{ says: ['fr'], read: ['fre'] }]],
  ])(
    'a dub stays out when the other file is one that %s',
    async (_name, others) => {
      const gone = { says, read: ['eng'], gone: true }
      const files = [{ says, read: ['rus'] }, gone, ...others]
      const { opened, told } = titleWith(files, inEnglish, cast)
      expect(await opened()).toBe('no_source')
      expect(told()).toContainEqual(['source', 'voice_unavailable'])
    },
  )

  test('files that only the Motor read leave the converter its limit', async () => {
    const files = [
      ...Array.from({ length: 3 }, () => ({ says, read: ['rus'] })),
      ...Array.from({ length: 5 }, () => ({ says, read: [], has: [] })),
    ]
    const { opened, converted } = titleWith(files, inEnglish, cast)
    await opened()
    expect(converted()).toHaveLength(3)
  })

  test('the converter is not asked for the same dubs again', async () => {
    const files = [
      { says, read: ['rus'], has: ['rus'] },
      { says, read: [], has: ['eng'] },
    ]
    const { opened, converted } = titleWith(files, inEnglish, cast)
    expect(await opened()).toEqual(['file1', 'en'])
    expect(converted()).toEqual(['1'])
  })

  test('a missing manual file does not authorize a different dub', async () => {
    const files = Array.from({ length: 6 }, () => ({
      says,
      read: ['rus'],
      has: ['rus'],
    }))
    const { opened, converted } = titleWith(files, inEnglish, {
      ...cast,
      handPicked: true,
      preferredFile: 'gone',
    })
    expect(await opened()).toBe('no_source')
    expect(converted()).toEqual([])
  })
})

test.each([
  ['voices that name no language', ['en'], ['und', 'und'], ''],
  ['a title with no known original', [], ['rus'], 'ru'],
])(
  'on the TV page, "Só estes" plays %s: nobody can tell that they are not hers',
  async (_name, originalAudio, has, language) => {
    const { opened } = titleWith(
      [{ says: ['en'], has }],
      { originalAudio },
      {
        capabilities: { nativeContainers: ['mkv'] },
        acceptedAudio: ['original'],
      },
    )
    expect(await opened()).toEqual(['file0', language])
  },
)
