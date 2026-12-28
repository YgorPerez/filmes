// @vitest-environment happy-dom
// The converted version of a file on the page of a TV (#4026), through the
// `<video>` and the converter's answers: what it asks for, and how much it
// holds.
import { afterEach, beforeEach, expect, test, vi } from 'vite-plus/test'
import { convertedFilm } from './converted-film'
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
  const lost = vi.fn<() => void>()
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
  expect(other.lost).toHaveBeenCalledOnce()
  expect(trouble.mock.lastCall).toEqual(['converted_film', { reason: 'error' }])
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

/** Another copy, which the converter also takes, is next in the queue. */
function waits(film: NonNullable<ReturnType<typeof convertedFilm>>) {
  film.standby!(
    {
      url: 'next',
      provider: 'test',
      detail: { audio: ['en'] },
      converts: { download: 'next', packed: true, never: false, original: [] },
    },
    1080,
    8000,
  )
}
/** Each answer in turn; the converter says nothing after the last one. */
function answers(...given: (() => Response)[]) {
  const asked: { at: number; signal: AbortSignal }[] = []
  vi.stubGlobal('fetch', async (_: string, options: RequestInit) => {
    const signal = options.signal!
    asked.push({ at: Date.now(), signal })
    const next = given.shift()
    if (next) return next()
    return new Promise<Response>((_done, fails) => {
      signal.addEventListener('abort', () => fails(signal.reason as Error))
    })
  })
  return asked
}

test('a queued copy cannot cut short a segment that already sent bytes', async () => {
  let signal: AbortSignal | undefined
  vi.stubGlobal('fetch', async (_: string, options: RequestInit) => {
    signal = options.signal!
    return new Response(
      new ReadableStream({
        start(stream) {
          stream.enqueue(new Uint8Array([0]))
        },
      }),
    )
  })
  const { film, lost } = await started(['en'])
  waits(film)
  await passes(7500)
  expect(signal?.aborted).toBe(false)
  expect(lost).not.toHaveBeenCalled()
  film.stop()
  expect(signal?.aborted).toBe(true)
})

test('a piece that gave its turn to a queued copy is not remembered as failed (#4758)', async () => {
  const asked = answers()
  const { film, lost } = await started(['en'], 60)
  waits(film)
  await passes(6900)
  expect(lost).not.toHaveBeenCalled()
  await passes(100)
  expect(lost).toHaveBeenCalledOnce()
  expect(asked).toHaveLength(1)
  expect(trouble.mock.calls).toEqual([
    ['first_byte', { reason: 'no_answer' }],
    ['converted_film', { reason: 'abort_error' }],
  ])
  film.stop()
  film.start(video, 60_000, lost)
  await passes(100)
  expect(asked).toHaveLength(2)
  film.stop()
})

test('a piece silent for its whole deadline is still remembered as failed (#4784)', async () => {
  const asked = answers()
  const { film, lost } = await started(['en'], 60)
  await passes(19_000)
  expect(lost).toHaveBeenCalledOnce()
  film.stop()
  film.start(video, 60_000, lost)
  await passes(100)
  expect(asked).toHaveLength(1)
  expect(lost).toHaveBeenCalledTimes(2)
  film.stop()
})

test('a refusal with a copy waiting is still remembered as a refusal (#4783)', async () => {
  let refuse: (() => void) | undefined
  const asked = vi.fn<() => Promise<Response>>(
    () =>
      new Promise((done) => {
        refuse = () => done(new Response(null, { status: 451 }))
      }),
  )
  vi.stubGlobal('fetch', asked)
  const { film, lost } = await started(['en'], 60)
  waits(film)
  refuse!()
  await passes(0)
  expect(lost).toHaveBeenCalledOnce()
  expect(trouble).toHaveBeenCalledWith('first_byte', { status: 451 })
  film.stop()
  film.start(video, 0, lost)
  await passes(100)
  expect(asked).toHaveBeenCalledOnce()
  film.stop()
})

test('a copy queued between two tries takes over from a silent retry', async () => {
  answers(() => new Response(null))
  const film = convertedFilm(about, { languages: ['en'], trouble })!
  const lost = vi.fn<() => void>()
  film.start(video, 60_000, lost)
  await passes(500)
  waits(film)
  await passes(8400)
  expect(lost).not.toHaveBeenCalled()
  await passes(100)
  expect(lost).toHaveBeenCalledOnce()
  film.stop()
})

test('a silent earlier piece gives its turn without spending the resume (#4785)', async () => {
  const empty = () => new Response(null)
  const asked = answers(empty, empty, empty)
  const { film, lost } = await started(['en'], 60)
  await passes(5000)
  expect(asked).toHaveLength(4)
  waits(film)
  await passes(7900)
  expect(lost).not.toHaveBeenCalled()
  await passes(100)
  expect(lost).toHaveBeenCalledOnce()
  film.stop()
  film.start(video, 60_000, lost)
  await passes(100)
  expect(asked).toHaveLength(5)
  film.stop()
})

test('a retry after a cut fragment keeps its whole deadline with a copy waiting', async () => {
  const asked = answers(
    () => new Response(new Blob([box('moov'), box('moof')])),
  )
  const { film, lost } = await started(['en'], 60)
  await passes(100)
  expect(asked).toHaveLength(2)
  waits(film)
  await passes(18_000)
  expect(lost).not.toHaveBeenCalled()
  await passes(1000)
  expect(lost).toHaveBeenCalledOnce()
  film.stop()
})
