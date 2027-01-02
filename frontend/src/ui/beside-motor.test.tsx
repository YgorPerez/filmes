// @vitest-environment happy-dom
// Beside the Motor, a file the browser opens by itself plays as it is, and the
// Motor takes it over when that fails (#6014).
import {
  useKeptThumbnails,
  usePlayer,
  useSeekThumbnails,
} from '@filmes/finder/web-player'
import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vite-plus/test'
import { filmingVideo } from './filming-video.fixture'
import { film } from './film-props.fixture'

const MOTOR = 'http://127.0.0.1:11471/'
const LINK = 'https://link.example/1.mkv'
const [A, B] = ['a', 'b'].map((id) => id.repeat(64)) as [string, string]

const element = (id: number[], ...body: number[]) => [
  ...id,
  0x40 | (body.length >> 8),
  body.length & 0xff,
  ...body,
]
const ascii = (text: string) => Array.from(new TextEncoder().encode(text))
/** The start of an MKV whose subtitle tracks have these codecs. */
const mkv = (...codecs: string[]) =>
  new Uint8Array([
    ...element([0x1a, 0x45, 0xdf, 0xa3]),
    ...element(
      [0x18, 0x53, 0x80, 0x67],
      ...element(
        [0x16, 0x54, 0xae, 0x6b],
        ...['V_MPEG4/ISO/AVC', 'A_AAC', ...codecs].flatMap((codec, index) =>
          element(
            [0xae],
            ...element([0xd7], index + 1),
            ...element([0x86], ...ascii(codec)),
            ...element([0x63, 0xa2], ...ascii('[Script Info]')),
            ...element([0x22, 0xb5, 0x9c], ...ascii('por')),
          ),
        ),
      ),
    ),
  ])

/** What the Motor reads of the file; none when it cannot. */
let head: Uint8Array<ArrayBuffer> | undefined
/** What the Motor's answer waits for. */
let held: Promise<unknown> | undefined
/** The Motor still runs. */
let running: boolean
/** What the server says of the file besides its link. */
let answer: object
let second: object
/** The next page offers a third file that plays directly. */
let third: boolean
/** What the server says of the title's subtitles. */
let subtitles: object
let asked: { url: string; body: Record<string, unknown> }[]
const resolved = () =>
  asked.filter(({ url }) => url.endsWith('resolver')).map(({ body }) => body)

async function motorSays(path: string) {
  asked.push({ url: path, body: {} })
  if (!running) throw new TypeError('refused')
  if (path === 'filmes') {
    if (held) await held
    return Response.json({ service: 'filmes-motor', ready: true, remux: true })
  }
  if (!path.startsWith('proxy/') || !head)
    return new Response(null, { status: 404 })
  return new Response(head, {
    status: 206,
    headers: { 'content-range': `bytes 0-1/${head.length}` },
  })
}

beforeEach(() => {
  localStorage.clear()
  localStorage.setItem('finder-motor-remux', '1')
  localStorage.setItem('finder-motor', '1')
  head = mkv('S_TEXT/ASS')
  running = true
  asked = []
  held = undefined
  second = { remux: true }
  third = false
  answer = { selfSufficient: true }
  subtitles = { position: 90_000, revisions: [1] }
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    if (url.startsWith(MOTOR)) return motorSays(url.slice(MOTOR.length))
    const body = JSON.parse(
      (init?.body as string | undefined) ?? '{}',
    ) as Record<string, unknown>
    asked.push({ url, body })
    if (!url.endsWith('resolver'))
      return Response.json(
        url.endsWith('legendas')
          ? subtitles
          : { position: 90_000, revisions: [1] },
      )
    const failed = body.failedFiles as string[]
    const next = third && failed.includes(B) ? 3 : failed.includes(A) ? 2 : 1
    return Response.json({
      next,
      fileId: [A, B, 'c'.repeat(64)][next - 1],
      url: `https://link.example/${next}.mkv`,
      audio: ['pt-BR'],
      sources: third ? [1, 2, 3] : [1, 2],
      ...(next === 1 ? answer : next === 2 ? second : { selfSufficient: true }),
    })
  })
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

async function open() {
  const { result } = renderHook(() => usePlayer(film, () => {}))
  await act(() => result.current.play(0))
  await waitFor(() => expect(result.current.source).toBeDefined())
  return result
}
const motorPlays = { container: 'remux', file: LINK, local: true }

it('plays the link as it is, and the Motor converts nothing', async () => {
  const player = await open()
  expect(player.current.source).toMatchObject({
    url: LINK,
    file: LINK,
    container: 'direct',
    selfSufficient: true,
  })
  await act(async () => void (await player.current.source!.inspected))
  expect(player.current.source?.url).toBe(LINK)
  expect(asked.some(({ url }) => url.startsWith('hlsv2/'))).toBe(false)
  expect(resolved()).toHaveLength(1)
})

it('the seek bar still has the frames of the Motor while the browser plays the MKV by itself', async () => {
  Object.assign(HTMLMediaElement, { HAVE_FUTURE_DATA: 3, NETWORK_IDLE: 1 })
  const player = await open()
  const { source } = player.current
  expect(source).toMatchObject({ container: 'direct', file: LINK })
  const plain = fetch
  const sheets: string[] = []
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    if (!url.startsWith(MOTOR + 'filmes/thumbnails')) return plain(url, init)
    sheets.push(new URL(url).searchParams.get('src')!)
    return Response.json({ key: 'k', interval: 60, ready: [0, 1], done: true })
  })
  const video = document.createElement('video')
  Object.defineProperties(video, {
    readyState: { value: 4 },
    duration: { value: 6000 },
    buffered: { value: { length: 1, start: () => 0, end: () => 60 } },
  })
  const { result } = renderHook(() =>
    useSeekThumbnails(
      video,
      source!.file ?? source!.url,
      6000,
      useKeptThumbnails('film'),
    ),
  )
  await waitFor(() =>
    expect(result.current.map(({ startTime }) => startTime)).toEqual([0, 60]),
  )
  expect(sheets).toEqual([LINK])
  expect(asked.some(({ url }) => url.startsWith('hlsv2/'))).toBe(false)
})

it('is converted as before when the server proves nothing', async () => {
  answer = { remux: true }
  const player = await open()
  expect(player.current.source).toMatchObject(motorPlays)
})

it.each(['error', 'silent', 'stalled'] as const)(
  'goes on through the Motor once after "%s", with the same file and no new search',
  async (trigger) => {
    const player = await open()
    await act(() => player.current.play(1, true, trigger))
    expect(player.current.source).toMatchObject({ ...motorPlays, fileId: A })
    expect(resolved()).toHaveLength(1)
    // Its own failure goes to the next file, as any other.
    await act(() => player.current.play(1, true, trigger))
    await waitFor(() => expect(player.current.source?.fileId).toBe(B))
    expect(resolved()).toHaveLength(2)
  },
)

it.each([
  { reader: 'en', remembered: true },
  { reader: undefined, remembered: true },
  { reader: undefined, remembered: false },
  { reader: undefined, remembered: false, exhausted: true },
  { reader: undefined, remembered: false, exhausted: true, subtitle: true },
])(
  'the Motor fails before a picture (reader $reader, remembered $remembered, exhausted $exhausted, subtitle $subtitle)',
  async ({ reader, remembered, exhausted, subtitle }) => {
    if (remembered)
      localStorage.setItem(
        'finder:quality:' +
          JSON.stringify([film.household, film.person, film.film]),
        '1080',
      )
    // Another file in the voice heard, and before it the original.
    const heard = reader ?? 'de'
    const voices = exhausted
      ? [['de'], ['ko'], ['ko']]
      : [reader ? ['de', 'en'] : ['de'], ['ja'], [heard]]
    const ids = [A, B, 'c'.repeat(64)]
    const sourceDetails = voices.map((audio, at) => ({
      next: at + 1,
      fileId: ids[at]!,
      resolution: 1080,
      audio,
    }))
    const before = fetch
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
      if (!url.endsWith('resolver')) return before(url, init)
      const body = JSON.parse(init!.body as string) as {
        failedFiles: string[]
        requestedAudio?: string
        expectedFile?: string
      }
      const found = sourceDetails.find(
        ({ fileId, audio }) =>
          (body.expectedFile ?? fileId) === fileId &&
          !body.failedFiles.includes(fileId) &&
          (!body.requestedAudio || audio.includes(body.requestedAudio)),
      )
      if (!found) return Response.json({ error: 'no_source' }, { status: 404 })
      return Response.json({
        ...found,
        url: `https://link.example/${found.next}.mkv`,
        sources: [1, 2, 3],
        sourceDetails,
        originalAudio: ['ja'],
        ...(found.next === 1 ? answer : { remux: true }),
      })
    })
    const props = {
      ...film,
      profile: { ...film.profile, preferredAudioLanguage: 'de' },
    }
    const { result: player } = renderHook(() => usePlayer(props, () => {}))
    await act(() => player.current.play(0))
    await waitFor(() => expect(player.current.source?.fileId).toBe(A))
    const { video: direct } = filmingVideo()
    if (exhausted) {
      await act(async () => {
        player.current.attach(direct)
        player.current.loaded(direct)
        direct.currentTime = subtitle ? 21 : 43
      })
    }
    if (reader)
      await act(async () => player.current.fileStart().plays?.(reader))
    await act(async () => player.current.recovered())
    const gate = Promise.withResolvers<void>()
    if (subtitle) {
      held = gate.promise
      await act(async () => player.current.styledFailed('ass_index', ASS, true))
      direct.currentTime = 43
    }
    await act(() =>
      player.current.play(1, true, remembered ? 'error' : 'stalled'),
    )
    await act(async () => gate.resolve())
    expect(player.current.source).toMatchObject({ ...motorPlays, fileId: A })
    // No picture came of it.
    await act(() => player.current.play(1, true, 'error'))
    async function expectResumedFilm() {
      expect(player.current.source?.url).toBe(LINK)
      const { video } = filmingVideo()
      await act(async () => {
        player.current.attach(video)
        player.current.loaded(video)
      })
      expect(video.currentTime).toBe(43)
    }
    if (exhausted) return expectResumedFilm()
    await waitFor(() =>
      expect(player.current.source?.fileId).toBe(remembered ? ids[2] : B),
    )
    expect(player.current.source?.missed).toBeUndefined()
  },
)

it.each([
  ['a text the page does not draw', mkv('S_TEXT/ASS', 'S_TEXT/UTF8')],
  ['a list of tracks that is cut short', mkv('S_TEXT/ASS').slice(0, 60)],
])('%s sends the file to the Motor', async (_, read) => {
  head = read
  const player = await open()
  await waitFor(() =>
    expect(player.current.source).toMatchObject({ ...motorPlays, fileId: A }),
  )
})

it.each([
  ['no subtitle', []],
  ['pictures, which the Motor does not give either', ['S_HDMV/PGS']],
])('%s leaves the file with the browser', async (_, codecs) => {
  head = mkv(...codecs)
  const player = await open()
  await act(async () => void (await player.current.source!.inspected))
  await act(async () => {})
  expect(player.current.source?.url).toBe(LINK)
})

it('a file of the wrong length does not go to the Motor', async () => {
  const player = await open()
  await act(() => player.current.play(1, true, 'wrong_length'))
  await waitFor(() => expect(player.current.source?.fileId).toBe(B))
})

it('another voice is asked of the server, and the Motor plays it', async () => {
  const player = await open()
  await act(async () => void player.current.chooseSource(1, 'ja'))
  await waitFor(() => expect(resolved()).toHaveLength(2))
  expect(resolved().at(-1)).toMatchObject({ requestedAudio: 'ja', motor: true })
  await waitFor(() =>
    expect(player.current.replacement?.source).toMatchObject(motorPlays),
  )
})

async function playingNative() {
  vi.useFakeTimers()
  Object.assign(HTMLMediaElement, {
    HAVE_METADATA: 1,
    HAVE_FUTURE_DATA: 3,
    NETWORK_IDLE: 1,
  })
  const { result } = renderHook(() => usePlayer(film, () => {}))
  await act(() => result.current.play(0))
  const screen = filmingVideo()
  const { video } = screen
  await act(async () => {
    result.current.attach(video)
    result.current.loaded(video)
    await video.play()
  })
  await act(() => screen.run(3000))
  act(() => result.current.track(video))
  return { result, screen, video }
}

it('hands a frozen picture to the Motor even as sound advances during its reply', async () => {
  answer = { selfSufficient: true, audio: ['ja'], originalAudio: ['ja'] }
  subtitles = { subtitles: [], delay: 0 }
  const { result, screen, video } = await playingNative()
  const before = motorAsks()
  const gate = Promise.withResolvers<void>()
  held = gate.promise
  screen.film.picture = false
  await act(() => screen.run(14000))
  expect(result.current.source).toMatchObject(onTheFile)
  expect(motorAsks()).toBe(before)
  await act(() => screen.run(3000))
  expect(motorAsks()).toBe(before + 1)
  const at = video.currentTime
  await act(async () => gate.resolve())
  expect(result.current.source).toMatchObject({
    ...motorPlays,
    fileId: A,
    audio: ['ja'],
  })
  expect(result.current.fileStart().time).toBeCloseTo(at, 0)
  expect(resolved()).toHaveLength(1)
})

it('keeps the native file when frames resume before the Motor answers', async () => {
  const { result, screen } = await playingNative()
  const gate = Promise.withResolvers<void>()
  held = gate.promise
  screen.film.picture = false
  await act(() => screen.run(15500))
  screen.film.picture = true
  await act(() => screen.run(500))
  await act(async () => gate.resolve())
  expect(result.current.source).toMatchObject(onTheFile)
})

it.each(['hidden', 'paused', 'seeking', 'starved', 'uncounted', 'moving'])(
  'does not hand off a picture while %s or count an earlier gap',
  async (why) => {
    const { result, screen, video } = await playingNative()
    const before = motorAsks()
    screen.film.picture = false
    await act(() => screen.run(8000))
    if (why === 'hidden')
      vi.spyOn(document, 'hidden', 'get').mockReturnValue(true)
    if (why === 'paused') video.pause()
    if (why === 'seeking')
      Object.defineProperty(video, 'seeking', { value: true })
    if (why === 'starved')
      Object.defineProperty(video, 'readyState', { value: 2 })
    if (why === 'uncounted')
      Object.assign(video, { getVideoPlaybackQuality: undefined })
    if (why === 'moving') screen.film.picture = true
    await act(() => screen.run(20000))
    expect(motorAsks()).toBe(before)
    expect(result.current.source).toMatchObject(onTheFile)
    expect(resolved()).toHaveLength(1)
  },
)

/** A film that plays for 3 seconds and then stands still, with `ahead` seconds
 * of it held, more by `arrives` each second. */
async function standsStill(ahead: number, arrives = 0, networkState = 2) {
  const { result, screen, video } = await playingNative()
  screen.film.goes = screen.film.picture = screen.film.sound = false
  const load = vi.spyOn(video, 'load')
  let end = video.currentTime + ahead
  Object.defineProperties(video, {
    readyState: { value: 2 },
    networkState: { value: networkState },
    buffered: { value: { length: 1, start: () => 0, end: () => end } },
  })
  for (let second = 0; second < 20; second++) {
    end += arrives
    await act(() => screen.run(1000))
  }
  return { result, load }
}

it('a picture that stands still with the film at hand goes on through the Motor from the same second', async () => {
  const { result } = await standsStill(30, 0, 1)
  expect(result.current.source).toMatchObject(motorPlays)
  expect(result.current.fileStart().time).toBeCloseTo(93, 0)
  expect(resolved()).toHaveLength(1)
})

it.each([
  ['with the film at hand, its Motor goes', 30, 1, [A]],
  ['with a slow link, the other goes', 0, 2, [A, B]],
] as const)(
  'before another file opens beside a picture that stands still: %s',
  async (_, ahead, networkState, files) => {
    const detail = { resolution: 1080, audio: ['pt-BR'] }
    answer = {
      ...detail,
      selfSufficient: true,
      originalAudio: ['pt-BR'],
      sourceDetails: [
        { ...detail, next: 1, fileId: A },
        { ...detail, next: 2, fileId: B },
      ],
    }
    const { result } = await standsStill(ahead, 0, networkState)
    expect(result.current.source?.fileId).toBe(A)
    const opened = resolved().map(({ expectedFile }) => expectedFile ?? A)
    expect([...new Set(opened)]).toEqual(files)
  },
)

it('a slow download stays on the file', async () => {
  const { result, load } = await standsStill(0, 0.04)
  expect(result.current.source).toMatchObject({ url: LINK, fileId: A })
  expect(load).not.toHaveBeenCalled()
})

// Chrome 159 told of 11.9 s that it did not hold, after a download that broke.
it.each([
  [0, 'loads'],
  [11.9, 'loads'],
  // It says that it rests, with nothing left to play.
  [0, 'rests'],
] as const)(
  'a download that stopped with %d s told ahead, in a browser that %s, is asked for again as before, and not of the Motor',
  async (ahead, browser) => {
    const { result, load } = await standsStill(
      ahead,
      0,
      browser === 'rests' ? 1 : 2,
    )
    expect(result.current.source).toMatchObject({ url: LINK, fileId: A })
    expect(load).toHaveBeenCalledTimes(1)
    expect(asked.some(({ url }) => url.startsWith('hlsv2/'))).toBe(false)
  },
)

it.each([
  [2, 'the next file'],
  [3, 'the Motor'],
  [4, 'the Motor'],
])('the browser’s error %s goes to %s', async (code, to) => {
  const player = await open()
  const { video } = filmingVideo()
  Object.defineProperty(video, 'error', { value: { code } })
  await act(async () => void player.current.attach(video))
  await act(() => player.current.mediaFailed(video, 1))
  await waitFor(() =>
    expect(player.current.source?.fileId).toBe(to === 'the Motor' ? A : B),
  )
  expect(player.current.source?.container).toBe('remux')
})

const ASS = {
  url: 'ass:3:hash',
  language: 'pt-BR',
  embedded: {} as never,
}
const onTheFile = { url: LINK, fileId: A }

it.each(['ass_index', 'ass_size', 'ass_cluster'])(
  'an ASS the page cannot take out of the file (%s) goes to the Motor',
  async (reason) => {
    const player = await open()
    await act(async () => player.current.styledFailed(reason, ASS, false))
    expect(player.current.source).toMatchObject({ ...motorPlays, fileId: A })
  },
)

it.each(['ass_read', 'ass_range'])(
  'a subtitle the network failed (%s) moves the film only when she puts it on again and it still fails',
  async (reason) => {
    const player = await open()
    const fails = (never: boolean, track = ASS) =>
      act(async () => player.current.styledFailed(reason, track, never))
    act(() => player.current.styledChosen(ASS.url))
    await fails(true)
    await fails(false)
    expect(player.current.source).toMatchObject(onTheFile)
    // Off and on again. It is read, and only later fails.
    act(() => player.current.styledChosen(undefined))
    act(() => player.current.styledChosen(ASS.url))
    await fails(false)
    await fails(true, { ...ASS, url: 'ass:4:hash' })
    expect(player.current.source).toMatchObject(onTheFile)
    await fails(true)
    expect(player.current.source).toMatchObject({ ...motorPlays, fileId: A })
  },
)

it('a subtitle from outside the file never moves it to the Motor', async () => {
  const player = await open()
  const outside = { url: 'https://subs.example/1.ass', language: 'pt-BR' }
  for (let turn = 0; turn < 2; turn++) {
    act(() => player.current.styledChosen(undefined))
    act(() => player.current.styledChosen(outside.url))
    await act(async () =>
      player.current.styledFailed('ass_read', outside, true),
    )
  }
  expect(player.current.source).toMatchObject(onTheFile)
})

/** The film opens while the Motor cannot read the file for its subtitles. */
async function opensUnread() {
  vi.useFakeTimers()
  head = undefined
  const { result } = renderHook(() => usePlayer(film, () => {}))
  await act(() => result.current.play(0))
  const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms))
  await pass(500)
  const reads = () => asked.filter(({ url }) => url.startsWith('proxy/')).length
  return { result, pass, reads }
}

it('a file the network did not let anyone read stays, and is read again after longer and longer waits', async () => {
  const { result, pass, reads } = await opensUnread()
  const at: number[] = []
  let seen = reads()
  for (let second = 1; second <= 130; second++) {
    await pass(1000)
    if (reads() > seen) at.push(second)
    seen = reads()
  }
  expect(at.length).toBeGreaterThan(3)
  expect(at.length).toBeLessThan(8)
  expect(result.current.source).toMatchObject(onTheFile)
})

it('a file is read again only once the film can spare the network', async () => {
  const { result, pass, reads } = await opensUnread()
  Object.assign(HTMLMediaElement, { HAVE_FUTURE_DATA: 3, NETWORK_IDLE: 1 })
  const { video } = filmingVideo()
  let readyState = 2
  Object.defineProperty(video, 'readyState', { get: () => readyState })
  Object.defineProperty(video, 'networkState', { value: 1 })
  await act(async () => {
    result.current.attach(video)
    result.current.loaded(video)
  })
  const before = reads()
  await pass(20_000)
  expect(reads()).toBeLessThanOrEqual(before + 1)
  const dry = reads()
  await pass(60_000)
  expect(reads()).toBe(dry)
  readyState = 4
  await pass(5000)
  expect(reads()).toBeGreaterThan(dry)
})

it.each([
  [
    'shows its styled subtitle',
    'S_TEXT/ASS',
    { url: LINK, styledSubtitles: [{ language: 'pt' }] },
  ],
  ['goes to the Motor for a text only that gives', 'S_TEXT/UTF8', motorPlays],
])('a file read late %s', async (_, codec, plays) => {
  const { result, pass } = await opensUnread()
  head = mkv(codec)
  await pass(3000)
  expect(result.current.source).toMatchObject({ ...plays, fileId: A })
})

it('with the Motor gone, a file that failed gives way to the next', async () => {
  const player = await open()
  running = false
  await act(() => player.current.play(1, true, 'error'))
  await waitFor(() => expect(resolved()).toHaveLength(2))
  expect(resolved().at(-1)).toMatchObject({ failedFiles: [A] })
})

/** The Motor is asked to open the file for a subtitle, and meanwhile the
 * browser fails on it. */
async function failsMeanwhile() {
  const player = await open()
  return {
    player,
    fails: () =>
      act(async () => {
        player.current.styledFailed('ass_index', ASS, true)
        void player.current.play(1, true, 'error')
      }),
  }
}

it('an error while the Motor opens the file for a subtitle leaves the file on', async () => {
  const { player, fails } = await failsMeanwhile()
  await fails()
  await waitFor(() =>
    expect(player.current.source).toMatchObject({ ...motorPlays, fileId: A }),
  )
  expect(resolved()).toHaveLength(1)
})

it('that error counts when the Motor turns out to be gone', async () => {
  const { fails } = await failsMeanwhile()
  running = false
  await fails()
  await waitFor(() => expect(resolved()).toHaveLength(2))
  expect(resolved().at(-1)).toMatchObject({ failedFiles: [A] })
})

it('with the Motor gone, a subtitle it would give does not take the film away', async () => {
  const player = await open()
  running = false
  await act(async () => player.current.styledFailed('ass_index', ASS, true))
  expect(player.current.source).toMatchObject(onTheFile)
  expect(resolved()).toHaveLength(1)
})

it.each(['silent', 'error'] as const)(
  'a second failure (%s) while the Motor is asked leaves the file on',
  async (second) => {
    const player = await open()
    const answers = Promise.withResolvers<void>()
    held = answers.promise
    await act(async () => {
      void player.current.play(1, true, 'error')
      void player.current.play(1, true, second)
    })
    expect(resolved()).toHaveLength(1)
    await act(async () => answers.resolve())
    await waitFor(() =>
      expect(player.current.source).toMatchObject({ ...motorPlays, fileId: A }),
    )
    expect(resolved()).toHaveLength(1)
  },
)

it('a Motor that does not answer in 5 seconds gives way to a direct file without another probe', async () => {
  second = { selfSufficient: true }
  vi.useFakeTimers()
  const { result } = renderHook(() => usePlayer(film, () => {}))
  await act(() => result.current.play(0))
  held = new Promise(() => {})
  await act(async () => void result.current.play(1, true, 'error'))
  await act(() => vi.advanceTimersByTimeAsync(4000))
  expect(resolved()).toHaveLength(1)
  const before = motorAsks()
  await act(() => vi.advanceTimersByTimeAsync(1000))
  expect(resolved().at(-1)).toMatchObject({ failedFiles: [A] })
  expect(result.current.source).toMatchObject({
    fileId: B,
    container: 'direct',
  })
  expect(motorAsks()).toBe(before)
})

it.each([
  { remux: true },
  { torrent: { infoHash: 'b'.repeat(40), fileIdx: 0, trackers: [] } },
])(
  'after a hang the same list advances past %j to a direct file',
  async (needsMotor) => {
    third = true
    const { player, fails, pass } = await hangs()
    second = needsMotor
    await fails('error')
    await pass(5000)
    expect(resolved().at(-1)).toMatchObject({
      from: 1,
      motor: true,
      torrents: true,
    })
    expect(player.current.source?.fileId).toBe(A)
    await pass(5000)
    expect(resolved().at(-1)).toMatchObject({
      from: 2,
      motor: true,
      torrents: true,
      failedFiles: [A, B],
    })
    expect(player.current.source).toMatchObject({
      next: 3,
      container: 'direct',
    })
    expect(localStorage.getItem('finder-motor-remux')).toBe('1')
  },
)

it('uses the Motor again as soon as it answers for the next file', async () => {
  const { player, fails, pass } = await hangs()
  second = { remux: true }
  const back = Promise.withResolvers<void>()
  held = back.promise
  await fails('error')
  await pass(5000)
  expect(player.current.source?.fileId).toBe(A)
  await act(async () => back.resolve())
  expect(player.current.source).toMatchObject({ fileId: B, container: 'remux' })
})

it('ends with the Motor message and uses it on the next play', async () => {
  const { player, fails, pass } = await hangs()
  second = { remux: true }
  await fails('error')
  await pass(10000)
  expect(player.current.failure?.message).toContain(
    'O Motor do filmes parou de responder.',
  )
  held = undefined
  answer = { remux: true }
  cleanup()
  const { result } = renderHook(() => usePlayer(film, () => {}))
  await act(() => result.current.play(0))
  expect(result.current.source).toMatchObject(motorPlays)
})

it('a Motor that was stopped for a subtitle, and came back, takes the file that fails', async () => {
  const player = await open()
  running = false
  await act(async () => player.current.styledFailed('ass_index', ASS, true))
  expect(player.current.source).toMatchObject(onTheFile)
  running = true
  await act(() => player.current.play(1, true, 'error'))
  await waitFor(() =>
    expect(player.current.source).toMatchObject({ ...motorPlays, fileId: A }),
  )
  expect(resolved()).toHaveLength(1)
})

type Answers = (url: string, init?: RequestInit) => Promise<Response>
const motorAsks = () => asked.filter(({ url }) => url === 'filmes').length

it('a stopped Motor is asked once for the subtitles of a file, and once more for one she puts on again', async () => {
  const player = await open()
  running = false
  const before = motorAsks()
  const fails = (reason: string, url = ASS.url) =>
    act(async () => player.current.styledFailed(reason, { ...ASS, url }, false))
  await fails('ass_index')
  expect(motorAsks()).toBe(before + 1)
  // Each read of the file fails again, and so does another of its tracks.
  await fails('ass_index')
  await fails('ass_cluster', 'ass:4:hash')
  expect(motorAsks()).toBe(before + 1)
  act(() => player.current.styledChosen(undefined))
  act(() => player.current.styledChosen(ASS.url))
  await fails('ass_index')
  await fails('ass_index')
  expect(motorAsks()).toBe(before + 2)
  expect(player.current.source).toMatchObject(onTheFile)
})

it('a subtitle that fails after the film does not hide that the film failed', async () => {
  const player = await open()
  running = false
  await act(async () => {
    void player.current.play(1, true, 'error')
    player.current.styledFailed('ass_index', ASS, true)
  })
  await waitFor(() => expect(resolved()).toHaveLength(2))
  expect(resolved().at(-1)).toMatchObject({ failedFiles: [A] })
})

/** The Motor hangs. `film` is the one on the screen, and nothing answers a
 * request for another file while `closed`. */
async function hangs() {
  second = { selfSufficient: true }
  vi.useFakeTimers()
  Object.assign(HTMLMediaElement, { HAVE_FUTURE_DATA: 3, NETWORK_IDLE: 1 })
  const plain = globalThis.fetch as Answers
  const state = { closed: false }
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    const given = await plain(url, init)
    if (state.closed && url.endsWith('resolver'))
      await new Promise((_, reject) =>
        init!.signal!.addEventListener('abort', () =>
          reject(new DOMException('', 'AbortError')),
        ),
      )
    return given
  })
  const { result: player } = renderHook(() => usePlayer(film, () => {}))
  await act(() => player.current.play(0))
  const { video } = filmingVideo()
  Object.defineProperties(video, {
    readyState: { value: 4, configurable: true },
    networkState: { value: 1, configurable: true },
  })
  await act(async () => {
    player.current.attach(video)
    player.current.loaded(video)
    await video.play()
  })
  held = new Promise(() => {})
  return {
    player,
    video,
    state,
    pass: (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms)),
    fails: (trigger: 'error' | 'stalled' | 'silent') =>
      act(async () => void player.current.play(1, true, trigger)),
    /** She picks the other file, and gives it up. */
    picks: async () => {
      state.closed = true
      await act(async () => void player.current.chooseSource(2))
      expect(player.current.pending).toBe(true)
    },
    cancels: async () => {
      state.closed = false
      await act(async () => player.current.stopRecovery(false))
    },
  }
}

it.each([
  ['the Motor plays it', true, { ...motorPlays, fileId: A }],
  ['the next file goes', false, { fileId: B }],
])(
  'a file that failed as she picked another, and gave it up, is not left there: %s',
  async (_, back, plays) => {
    const { player, pass, fails, picks, cancels } = await hangs()
    await fails('error')
    await picks()
    await pass(6000)
    held = undefined
    running = back
    await cancels()
    await pass(1000)
    expect(player.current.source).toMatchObject(plays)
  },
)

it('nor is it left there when she had given up a pick before', async () => {
  const { player, pass, fails, picks, cancels } = await hangs()
  for (let turn = 0; turn < 2; turn++) {
    await picks()
    await cancels()
    await fails('error')
  }
  await picks()
  await cancels()
  await pass(6000)
  expect(player.current.source).toMatchObject({ fileId: B })
})

it('one that waits for its download as she gives the pick up goes as any that failed', async () => {
  const { player, video, pass, fails, picks, cancels } = await hangs()
  await fails('stalled')
  await picks()
  Object.defineProperties(video, {
    readyState: { value: 2 },
    networkState: { value: 2 },
  })
  await cancels()
  await pass(1000)
  expect(player.current.source).toMatchObject({ fileId: B })
})

it('a file that fails while the one before it still waits for the Motor gives way to the next', async () => {
  const { player, pass, fails, picks, cancels } = await hangs()
  await picks()
  await cancels()
  const plain = globalThis.fetch as Answers
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    const given = await plain(url, init)
    if (!url.endsWith('resolver')) return given
    return Response.json({
      ...((await given.json()) as object),
      next: 2,
      fileId: B,
      url: 'https://link.example/2.mkv',
      ...answer,
      remux: undefined,
    })
  })
  await fails('error')
  await act(() => player.current.play(1))
  expect(player.current.source).toMatchObject({
    fileId: B,
    container: 'direct',
  })
  await pass(2000)
  await act(async () => void player.current.play(2, true, 'error'))
  const before = resolved().length
  await pass(3500)
  // The one before is over by now, and this one still waits.
  await act(async () => void player.current.play(2, true, 'silent'))
  expect(resolved()).toHaveLength(before)
  await pass(2000)
  expect(resolved()).toHaveLength(before + 1)
  expect(resolved().at(-1)!.failedFiles).toContain(B)
})

it.each([
  ['stalled', 2, 'stays', onTheFile],
  ['stalled', 0, 'goes', { fileId: B }],
  // It played all along, with no sound.
  ['silent', 2, 'goes', { fileId: B }],
] as const)(
  'a file that failed (%s) and played %i s more while the Motor hung %s',
  async (trigger, seconds, _, plays) => {
    const { player, video, pass, fails } = await hangs()
    await fails(trigger)
    video.currentTime += seconds
    await pass(6000)
    expect(player.current.source).toMatchObject(plays)
  },
)

it('a film that stands still after a subtitle asked for the Motor counts from where it stopped', async () => {
  const { player, video, pass, fails } = await hangs()
  await act(async () => player.current.styledFailed('ass_index', ASS, true))
  video.currentTime += 3
  await fails('stalled')
  await pass(6000)
  expect(resolved().at(-1)).toMatchObject({ failedFiles: [A] })
})

it('a picture that went on by itself during a pick stays when she gives the pick up', async () => {
  const { player, video, pass, fails, picks, cancels } = await hangs()
  await fails('stalled')
  await picks()
  video.currentTime += 2
  await cancels()
  await pass(6000)
  expect(player.current.source).toMatchObject(onTheFile)
  // Only the one she gave up was asked for.
  expect(resolved()).toHaveLength(2)
})

it('the Motor starts at the place she had just asked for', async () => {
  const player = await open()
  const { video } = filmingVideo()
  // The file breaks before it gets there: no event tells the place.
  for (const name of ['seeking', 'seeked'])
    video.addEventListener(name, (event) => event.stopImmediatePropagation())
  await act(async () => {
    player.current.attach(video)
    player.current.loaded(video)
    await video.play()
  })
  video.currentTime = 1500
  Object.defineProperty(video, 'seeking', { value: true })
  await act(() => player.current.play(1, true, 'error'))
  expect(player.current.source).toMatchObject(motorPlays)
  expect(player.current.fileStart().time).toBe(1500)
})

it('the Motor reads the whole file for a subtitle only once the film can spare the network', async () => {
  vi.useFakeTimers()
  Object.assign(HTMLMediaElement, { HAVE_FUTURE_DATA: 3, NETWORK_IDLE: 1 })
  subtitles = { subtitles: [], delay: 0, local: ['embedded'] }
  const { result } = renderHook(() => usePlayer(film, () => {}))
  await act(() => result.current.play(0))
  const { video } = filmingVideo()
  let readyState = 2
  Object.defineProperty(video, 'readyState', { get: () => readyState })
  Object.defineProperty(video, 'networkState', { value: 1 })
  const reads = () => asked.filter(({ url }) => url.includes('embedded'))
  await act(async () => {
    result.current.attach(video)
    result.current.loaded(video)
  })
  await act(() => vi.advanceTimersByTimeAsync(5000))
  expect(result.current.source).toMatchObject({ needsEmbedded: true })
  expect(reads()).toHaveLength(0)
  readyState = 4
  await act(() => vi.advanceTimersByTimeAsync(2000))
  expect(reads()).not.toHaveLength(0)
})

it('a search with the subtitle inside the file, left halfway, keeps the ones already listed (#6039)', async () => {
  const listed = {
    language: 'pt-BR',
    match: 'hash',
    url: '/api/legendas/a.vtt',
  }
  subtitles = { subtitles: [listed], delay: 0, local: ['embedded'] }
  const fetched = globalThis.fetch as (
    url: string,
    init?: RequestInit,
  ) => Promise<Response>
  let halfway = 0
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    if (url.startsWith(MOTOR) && url.includes('embedded'))
      return Response.json({ done: true, noTrack: true })
    if (
      !url.endsWith('legendas') ||
      !((init?.body as string | undefined) ?? '').includes('"embedded"')
    )
      return fetched(url, init)
    halfway++
    const signal = init!.signal!
    return new Promise((_, reject) =>
      signal.addEventListener('abort', () => reject(signal.reason as Error)),
    )
  })
  Object.assign(HTMLMediaElement, { HAVE_FUTURE_DATA: 3, NETWORK_IDLE: 1 })
  const player = await open()
  const show = async () => {
    const { video } = filmingVideo()
    Object.defineProperties(video, {
      readyState: { value: 4 },
      networkState: { value: 1 },
    })
    await act(async () => {
      player.current.attach(video)
      player.current.loaded(video)
    })
  }
  await show()
  await waitFor(() => expect(halfway).toBe(1))
  await show()
  await act(async () => {})
  expect(player.current.source?.subtitles).toMatchObject([listed])
})
