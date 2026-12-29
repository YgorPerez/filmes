// @vitest-environment happy-dom
// The converter gave nothing of a file whose first track is not hers: another
// is looked for, and she is asked before another language plays (#3319).
import { askFirstText } from '@filmes/finder/ask-first'
import type { ConversionProbe } from '@filmes/finder/converted-file'
import { preparingNote } from '@filmes/finder/preparation-words'
import { receiveFailures } from '@filmes/finder/failure-report'
import { usePlayer, type FilmPlayerProps } from '@filmes/finder/web-player'
import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vite-plus/test'
import { film as sample } from './film-props.fixture'

type Body = Record<string, unknown> & {
  expectedFile?: string
  failedFiles: string[]
  manual?: boolean
  from: number
}
const [A, B, ALONE] = ['a', 'b', 'c'].map((id) => id.repeat(64)) as [
  string,
  string,
  string,
]
const file = (next: number, fileId: string, audio = ['de', 'en']) => ({
  next,
  fileId,
  resolution: 1080,
  audio,
  addons: ['torrentio'],
})

let files: ReturnType<typeof file>[]
/** The file that plays by itself, once the server knows it. */
let known: string | undefined
let resolved: Body[]
/** The checks asked, with what answers each. */
let checks: { body: Body; answer: (found: object, status?: number) => void }[]
/** Links Real-Debrid refuses. */
let refused: Set<string>
/** The file that the debrid downloads. */
let downloading: string | undefined
let titles = 0
let film: FilmPlayerProps

/** The file a request names, the one at her place, or the best one left. */
function wantedFile({ expectedFile, manual, from, failedFiles }: Body) {
  const all =
    known && !files.some(({ fileId }) => fileId === known)
      ? [file(9, known, ['de']), ...files]
      : files
  if (expectedFile) return all.find((f) => f.fileId === expectedFile)
  if (manual) return files[from]
  return all.find((f) => !failedFiles.includes(f.fileId))
}

function resolver(body: Body) {
  resolved.push(body)
  const chosen = wantedFile(body)
  if (!chosen || refused.has(chosen.fileId))
    return Response.json({ error: 'no_source' }, { status: 404 })
  if (chosen.fileId === downloading)
    return Response.json(
      { advance: { ...chosen, reason: 'preparing', remaining: 0 } },
      { status: 202 },
    )
  return Response.json({
    ...chosen,
    url: `https://link.example/${chosen.next}`,
    linkId: 'link' + chosen.next,
    download: 'D' + chosen.next,
    selfSufficient: chosen.fileId === known || undefined,
    originalAudio: ['de'],
    sources: files.map((f) => f.next),
    sourceDetails: files,
  })
}

beforeEach(() => {
  vi.useFakeTimers()
  Object.assign(HTMLMediaElement, { HAVE_METADATA: 1, HAVE_FUTURE_DATA: 3 })
  localStorage.clear()
  const profile = { ...sample.profile, preferredAudioLanguage: 'original' }
  // The page's memory of the checks outlives a test.
  film = {
    ...sample,
    profile,
    film: `tt93${String(++titles).padStart(5, '0')}`,
    position: 620_000,
  } as FilmPlayerProps
  files = [file(1, A), file(2, B)]
  known = undefined
  resolved = []
  checks = []
  refused = new Set()
  downloading = undefined
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    const body = JSON.parse((init?.body as string) ?? '{}') as Body
    if (url.includes('127.0.0.1'))
      return Response.json({ service: 'filmes-motor', ready: true })
    if (url.endsWith('/resolver')) return resolver(body)
    if (url.endsWith('/conferir'))
      return new Promise<Response>((resolve) =>
        checks.push({
          body,
          answer: (found, status = 200) =>
            resolve(Response.json(found, { status })),
        }),
      )
    if (url.endsWith('/conversao'))
      return Response.json({ url: 'https://converter.example', audio: [] })
    return Response.json({ position: 620_000, revisions: [1] })
  })
  vi.spyOn(console, 'warn').mockImplementation(() => {})
})
afterEach(() => {
  cleanup()
  delete document.documentElement.dataset.finderExtension
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

const pass = (ms = 0) =>
  act(async () => void (await vi.advanceTimersByTimeAsync(ms)))

/** An element on the screen; with a picture, it has begun. */
function element(readyState = 0) {
  const video = document.createElement('video')
  Object.defineProperties(video, {
    readyState: { configurable: true, value: readyState },
    duration: { value: 6000 },
    textTracks: { value: Object.assign(new EventTarget(), { length: 0 }) },
  })
  return video
}

/** The film pressed play on, its first file on the screen with no picture. */
async function open(play?: (player: ReturnType<typeof usePlayer>) => unknown) {
  const { result, unmount } = renderHook(() => usePlayer(film, () => {}))
  const player = () => result.current
  await act(async () => void (play ? play(player()) : player().play(0)))
  await pass()
  await act(async () => void player().attach(element()))
  let chosen: string | undefined = 'waiting'
  return {
    player,
    unmount,
    shown: () => player().source?.fileId,
    /** What the file's start was told to do. */
    chosen: () => chosen,
    /** The converter gave nothing: German is one of the file's tracks, or
     * (`undefined`) nobody could read which it has. */
    async fails(language?: string, gives?: ConversionProbe) {
      chosen = 'waiting'
      await act(async () => {
        const start = player().fileStart()
        if (gives) start.unconverted(gives)
        void start.another(language).then((next) => (chosen = next))
      })
      await pass()
    },
    choose: (choice: 'another' | 'again') =>
      act(async () => player().askedFirst!.choose(choice)),
  }
}
const answer = async (found: object, status?: number) => {
  await act(async () => checks.at(-1)!.answer(found, status))
  await pass()
}

it('looks for another file first, and asks only once there is none', async () => {
  const page = await open()
  await page.fails('de')
  expect(checks).toHaveLength(1)
  expect(page.player().askedFirst).toBeUndefined()
  expect(page.chosen()).toBe('waiting')
  await answer({})
  expect(page.player().askedFirst).toMatchObject({
    language: 'de',
    picked: false,
  })
  expect(page.chosen()).toBe('waiting')
  expect(page.shown()).toBe(A)
})

it('the notice is a failure the server hears of, once, with what the converter answered', async () => {
  const send = vi.fn<(failure: object) => void>()
  const stop = receiveFailures({ leaves: async () => false, send })
  const page = await open()
  page.player().fileStart().note({
    step: 'conversion',
    reason: 'failed',
    origin: 'converter/unreachable',
    status: 503,
  })
  await page.fails('de')
  expect(send).not.toHaveBeenCalled()
  await answer({})
  await page.fails('de')
  await answer({})
  stop()
  expect(send).toHaveBeenCalledTimes(1)
  expect(send.mock.lastCall![0]).toMatchObject({
    operation: 'playback',
    code: 'converter_failed',
    file: { id: A },
    steps: expect.arrayContaining([
      expect.objectContaining({ origin: 'converter/unreachable', status: 503 }),
    ]),
  })
})

it('asks too of a file whose tracks nobody could read, when its name has her language', async () => {
  const page = await open()
  await page.fails()
  await answer({})
  expect(page.player().askedFirst?.language).toBe('de')
})

it('a file that never had her language plays as before', async () => {
  files = [file(1, A, ['en', 'fr'])]
  const page = await open()
  await page.fails()
  expect(page.chosen()).toBe('another')
  expect(checks).toHaveLength(0)
})

it('the file the check finds plays, where she stopped', async () => {
  const page = await open()
  await page.fails('de')
  known = ALONE
  await answer({ fileId: ALONE })
  expect(page.shown()).toBe(ALONE)
  expect(page.player().source).toMatchObject({ selfSufficient: true })
  expect(page.player().askedFirst).toBeUndefined()
  expect(page.chosen()).toBeUndefined()
  const video = element(1)
  await act(async () => {
    page.player().attach(video)
    page.player().loaded(video)
  })
  expect(video.currentTime).toBe(620)
})

/** Played after the title's page was open for long enough to have it checked. */
const openChecked = () =>
  open(async (player) => {
    await vi.advanceTimersByTimeAsync(1000)
    await player.play(0)
  })

it('joins the check the page has running', async () => {
  const page = await openChecked()
  await page.fails('de')
  expect(checks).toHaveLength(1)
  await answer({})
  expect(page.player().askedFirst?.language).toBe('de')
})

it('looks again when a recent check found nothing', async () => {
  const page = await openChecked()
  await answer({})
  await page.fails('de')
  expect(page.player().askedFirst).toBeUndefined()
  expect(checks).toHaveLength(2)
  await answer({ error: 'provider_unavailable' }, 502)
  expect(page.player().askedFirst?.language).toBe('de')
})

it('a file already found plays with no new check', async () => {
  const page = await openChecked()
  known = ALONE
  await answer({ fileId: ALONE })
  await page.fails('de')
  expect(page.shown()).toBe(ALONE)
  expect(checks).toHaveLength(1)
})

it('a found file that Real-Debrid refuses ends in the question', async () => {
  const page = await open()
  await page.fails('de')
  known = ALONE
  refused.add(ALONE)
  await answer({ fileId: ALONE })
  expect(page.shown()).toBe(A)
  expect(page.player().askedFirst?.language).toBe('de')
})

it('a check that fails ends in the question', async () => {
  const page = await open()
  await page.fails('de')
  await answer({ error: 'provider_unavailable' }, 502)
  expect(page.player().askedFirst?.language).toBe('de')
})

it('a check that never answers ends in the question, at its own limit', async () => {
  vi.spyOn(AbortSignal, 'timeout').mockImplementation((ms) => {
    const over = new AbortController()
    setTimeout(() => over.abort(), ms)
    return over.signal
  })
  const page = await open()
  await page.fails('de')
  await pass(29_000)
  expect(page.player().askedFirst).toBeUndefined()
  await pass(1000)
  expect(page.player().askedFirst?.language).toBe('de')
})

it('"Assistir em outro idioma" plays the file, and is not asked again in this play', async () => {
  const page = await open()
  await page.fails('de')
  await answer({})
  await page.choose('another')
  expect(page.chosen()).toBe('another')
  expect(page.player().askedFirst).toBeUndefined()
  expect(page.shown()).toBe(A)
  await page.fails('de')
  expect(page.chosen()).toBe('another')
  expect(checks).toHaveLength(1)
})

it('"Tentar de novo" starts the search over, then follows the same order', async () => {
  const page = await open()
  await page.fails('de')
  await answer({})
  const before = resolved.length
  await page.choose('again')
  await pass()
  expect(page.player().askedFirst).toBeUndefined()
  expect(resolved).toHaveLength(before + 1)
  expect(page.shown()).toBe(A)
  await page.fails('de')
  expect(checks).toHaveLength(2)
  await answer({})
  expect(page.player().askedFirst?.language).toBe('de')
})

/** A converter that is down until `back`, and how often it was asked. */
function converter() {
  let works = false
  const gives = vi.fn<() => Promise<boolean>>(async () => works)
  return { gives, back: () => (works = true) }
}

it('the video starts by itself once the converter is back (#3391)', async () => {
  const page = await open()
  const { gives, back } = converter()
  await page.fails('de', gives)
  await answer({})
  expect(page.player().askedFirst).toMatchObject({ waiting: true })
  const before = resolved.length
  await pass(10_000)
  expect(gives).toHaveBeenCalledTimes(1)
  expect(page.player().askedFirst?.language).toBe('de')
  back()
  await pass(20_000)
  expect(gives).toHaveBeenCalledTimes(2)
  expect(page.player().askedFirst).toBeUndefined()
  expect(resolved).toHaveLength(before + 1)
  expect(page.shown()).toBe(A)
  await pass(600_000)
  expect(gives).toHaveBeenCalledTimes(2)
})

it('a file she picked by hand starts by itself too', async () => {
  const page = await open((player) => player.chooseSource(2))
  const { gives, back } = converter()
  await page.fails('de', gives)
  back()
  await pass(10_000)
  expect(page.chosen()).toBe('again')
  expect(page.shown()).toBe(B)
})

it('a hidden page does not ask the converter', async () => {
  const page = await open()
  const { gives, back } = converter()
  await page.fails('de', gives)
  await answer({})
  back()
  const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true)
  await pass(10_000)
  expect(gives).not.toHaveBeenCalled()
  hidden.mockReturnValue(false)
  await pass(20_000)
  expect(page.player().askedFirst).toBeUndefined()
})

it.each<[string, (page: Awaited<ReturnType<typeof open>>) => unknown]>([
  ['her choice', (page) => page.choose('another')],
  ['leaving', (page) => act(async () => page.player().stopRecovery(false))],
])('%s ends the asking', async (_, ends) => {
  const page = await open()
  const { gives } = converter()
  await page.fails('de', gives)
  await answer({})
  await ends(page)
  await pass(600_000)
  expect(gives).not.toHaveBeenCalled()
})

it('nothing says it starts by itself when no converter is asked again', async () => {
  const page = await open()
  await page.fails()
  await answer({})
  expect(page.player().askedFirst).toMatchObject({ waiting: false })
})

it('a file she picked by hand is asked about, never swapped', async () => {
  known = ALONE
  const page = await open((player) => player.chooseSource(2))
  await page.fails('de')
  expect(checks).toHaveLength(0)
  expect(page.shown()).toBe(B)
  expect(page.player().askedFirst).toMatchObject({ picked: true })
  // The same file again, by its own start.
  await page.choose('again')
  expect(page.chosen()).toBe('again')
  expect(page.shown()).toBe(B)
})

it('one she picks while another plays comes to the screen to be asked about', async () => {
  const page = await open()
  await act(async () => void page.player().attach(element(4)))
  await act(async () => page.player().recovered())
  await act(async () => void page.player().chooseSource(2))
  await pass()
  expect(page.player().replacement?.source.fileId).toBe(B)
  let next: string | undefined = 'waiting'
  await act(async () => {
    void page
      .player()
      .fileStart(B)
      .another('de')
      .then((said) => (next = said))
  })
  await pass()
  expect(page.shown()).toBe(B)
  expect(page.player().askedFirst).toMatchObject({ picked: true })
  await page.choose('another')
  expect(next).toBe('another')
})

it('one tried for a language she asked for gives way to the next in it', async () => {
  files = [file(1, A, ['en']), file(2, B), file(3, ALONE)]
  const page = await open()
  await act(async () => void page.player().attach(element(4)))
  await act(async () => page.player().recovered())
  await act(async () => void page.player().chooseSource(2, 'de'))
  await pass()
  expect(page.player().replacement?.source.fileId).toBe(B)
  await act(async () => void page.player().fileStart(B).another('de'))
  await pass()
  expect(page.player().askedFirst).toBeUndefined()
  expect(page.shown()).toBe(A)
  expect(page.player().replacement?.source.fileId).toBe(ALONE)
})

/** The title again, from the link it played by. */
async function reopened() {
  const first = await open()
  await act(async () => void first.player().attach(element(4)))
  await act(async () => first.player().recovered())
  first.unmount()
  return open()
}

it('the link kept from the last time waits for her answer too', async () => {
  const page = await reopened()
  await page.fails('de')
  await answer({})
  const { length } = resolved
  // Past the time a kept link has to show the film.
  await pass(60_000)
  expect(page.player().askedFirst?.language).toBe('de')
  expect(page.shown()).toBe(A)
  expect(resolved).toHaveLength(length)
})

it('and has its whole time to show the film once she answered', async () => {
  const page = await reopened()
  await page.fails('de')
  await answer({})
  const { length } = resolved
  await pass(19_000)
  await page.choose('another')
  await pass(19_000)
  expect(page.shown()).toBe(A)
  expect(resolved).toHaveLength(length)
  // A link that shows nothing is still left behind.
  await pass(1000)
  expect(resolved.length).toBeGreaterThan(length)
})

it.each([
  ['Cancelar', false],
  ['Escolher fonte', true],
])(
  '"%s" while another file is looked for ends the search',
  async (_, choose) => {
    const page = await open()
    await page.fails('de')
    await act(async () => page.player().stopRecovery(choose))
    const { length } = resolved
    known = ALONE
    await answer({ fileId: ALONE })
    expect(resolved).toHaveLength(length)
    expect(page.shown()).toBe(choose ? A : undefined)
    expect(page.player().askedFirst).toBeUndefined()
  },
)

it('nothing is asked of a play she left for another source', async () => {
  const page = await open()
  await page.fails('de')
  await act(async () => page.player().supply('blob:hers'))
  await answer({})
  expect(page.player().askedFirst).toBeUndefined()
  expect(page.player().source?.supplied).toBe(true)
})

it.each(['the Extension', 'the Motor'])(
  'with %s, the file plays as before',
  async (which) => {
    const page = await open()
    if (which === 'the Motor') localStorage.setItem('finder-motor', '1')
    else document.documentElement.dataset.finderExtension = '1.0'
    await page.fails('de')
    expect(page.chosen()).toBe('another')
    expect(checks).toHaveLength(0)
  },
)

it('files in her language that only the converter plays end in the question, not in another language', async () => {
  files = [file(1, A, ['de']), file(2, B, ['en'])]
  const page = await open()
  await act(async () => void page.player().play(1, true))
  await pass()
  expect(page.shown()).toBe(A)
  await answer({})
  expect(page.player().askedFirst?.language).toBe('de')
  await page.choose('another')
  await pass()
  expect(page.shown()).toBe(B)
  expect(page.player().pending).toBe(false)
})

it('and "Tentar de novo" there tries those files again', async () => {
  files = [file(1, A, ['de']), file(2, B, ['en'])]
  const page = await open()
  await act(async () => void page.player().play(1, true))
  await pass()
  await answer({})
  await page.choose('again')
  await pass()
  expect(resolved.at(-1)!.failedFiles).toEqual([])
  expect(page.shown()).toBe(A)
  expect(page.player().pending).toBe(false)
})

const AGENTS = {
  android: 'Mozilla/5.0 (Linux; Android 15; Pixel 9) Chrome/142.0.0.0 Mobile',
  iphone: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Safari/604.1',
  windows: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/142.0.0.0',
}
it.each([
  ['android', { app: true, motor: false }],
  ['windows', { app: false, motor: true }],
  ['iphone', { app: false, motor: false }],
] as const)('on %s it offers only what is there', async (agent, ways) => {
  vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(AGENTS[agent])
  const page = await open()
  await page.fails('de')
  await answer({})
  const { app, motor } = page.player().askedFirst!
  expect({ app: Boolean(app), motor: Boolean(motor) }).toEqual(ways)
})

it('advances to the next candidate source after converter failure and 409 proxy refusal without reporting converter_failed', async () => {
  files = [file(1, A, ['de', 'en']), file(2, B, ['de'])]
  const send = vi.fn<(failure: object) => void>()
  const stop = receiveFailures({ leaves: async () => false, send })
  const page = await open()
  page.player().fileStart().note({
    step: 'link',
    reason: 'unread',
    format: 'proxy',
    origin: 'refused',
    status: 409,
  })
  page.player().fileStart().note({
    step: 'conversion',
    reason: 'failed',
    format: 'server',
    origin: 'converter/silent',
  })
  await page.fails('de')
  stop()
  expect(page.shown()).toBe(B)
  expect(page.player().askedFirst).toBeUndefined()
  expect(page.chosen()).toBeUndefined()
  expect(send).not.toHaveBeenCalled()
})

it('after a file that neither the converter nor the proxy gives, the next in her language is waited for as it downloads (#4669)', async () => {
  files = [file(1, A, ['de', 'en']), file(2, B, ['de'])]
  const page = await open()
  downloading = B
  page.player().fileStart().note({
    step: 'link',
    reason: 'unread',
    format: 'proxy',
    origin: 'refused',
    status: 409,
  })
  await page.fails('de')
  await pass(60_000)
  expect(page.player().askedFirst).toBeUndefined()
  expect(page.player().recovering).toBe(preparingNote('opens'))
  downloading = undefined
  await pass(10_000)
  expect(page.shown()).toBe(B)
  expect(page.player().failure).toBeUndefined()
})

it('a film that stopped before the next source took over from its proxy is told as one pause of its own file', async () => {
  files = [file(1, A, ['de', 'en']), file(2, B, ['de'])]
  const send = vi.fn<(failure: object) => void>()
  const stop = receiveFailures({ leaves: async () => false, send })
  const page = await open()
  const video = element(4)
  Object.defineProperties(video, {
    paused: { value: false },
    currentTime: { writable: true, value: 700 },
    buffered: { value: { length: 0 } },
  })
  await act(async () => {
    page.player().attach(video)
    page.player().recovered()
  })
  for (let i = 0; i < 10; i++) {
    video.currentTime += 0.5
    await pass(500)
  }
  Object.defineProperty(video, 'readyState', { value: 2 })
  // As a browser does: the stop counts from here, not from the next look.
  video.dispatchEvent(new Event('waiting'))
  await pass(4000)
  page.player().fileStart().note({
    step: 'link',
    reason: 'unread',
    format: 'proxy',
    origin: 'format',
  })
  await page.fails('de')
  expect(page.shown()).toBe(B)
  page.unmount()
  stop()
  expect(send).toHaveBeenCalledTimes(1)
  expect(send.mock.lastCall![0]).toMatchObject({
    code: 'media_paused',
    file: { id: A },
    stutter: { times: 1, total: 4000 },
  })
})

it('advances past unreadable proxy fallback and reports converter_failed only when no further candidate can play', async () => {
  files = [file(1, A, ['de', 'en']), file(2, B, ['de', 'en'])]
  const send = vi.fn<(failure: object) => void>()
  const stop = receiveFailures({ leaves: async () => false, send })
  const page = await open()
  page.player().fileStart().note({
    step: 'link',
    reason: 'unread',
    format: 'proxy',
    origin: 'format',
  })
  await page.fails('de')
  expect(page.shown()).toBe(B)
  expect(page.player().askedFirst).toBeUndefined()
  expect(send).not.toHaveBeenCalled()

  page.player().fileStart().note({
    step: 'link',
    reason: 'unread',
    format: 'proxy',
    origin: 'refused',
    status: 409,
  })
  await page.fails('de')
  await answer({})
  stop()
  expect(page.shown()).toBe(B)
  expect(page.player().askedFirst).toMatchObject({
    language: 'de',
    picked: false,
  })
  expect(send).toHaveBeenCalledTimes(1)
  expect(send.mock.lastCall![0]).toMatchObject({
    operation: 'playback',
    code: 'converter_failed',
    file: { id: B },
  })
})

it('a manually picked file is still asked about rather than swapped after a 409 proxy refusal', async () => {
  files = [file(1, A, ['de', 'en']), file(2, B, ['de'])]
  const page = await open((player) => player.chooseSource(1))
  page.player().fileStart().note({
    step: 'link',
    reason: 'unread',
    format: 'proxy',
    origin: 'refused',
    status: 409,
  })
  await page.fails('de')
  expect(page.shown()).toBe(A)
  expect(page.player().askedFirst).toMatchObject({
    language: 'de',
    picked: true,
  })
})

it('a refused probe ends automatic recovery without choosing another language', async () => {
  const page = await open()
  const gives = vi.fn<ConversionProbe>(async () => 'refused')
  await page.fails('de', gives)
  await answer({})
  await pass(10_000)
  expect(page.player().askedFirst?.waiting).toBe(false)
  expect(askFirstText(page.player().askedFirst!).why).toContain(
    'recusou este arquivo',
  )
  await pass(600_000)
  expect(gives).toHaveBeenCalledOnce()
  expect(page.chosen()).toBe('waiting')
})
