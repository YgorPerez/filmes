// @vitest-environment happy-dom
// Beside the Motor, a file the browser opens by itself plays as it is, and the
// Motor takes it over when that fails (#6014).
import { usePlayer } from '@filmes/finder/web-player'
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
        ...['V_MPEG4/ISO/AVC', 'A_AAC', ...codecs].flatMap((codec) =>
          element([0xae], ...element([0x86], ...ascii(codec))),
        ),
      ),
    ),
  ])

/** What the Motor reads of the file; none when it cannot. */
let head: Uint8Array<ArrayBuffer> | undefined
/** The Motor still runs. */
let running: boolean
/** What the server says of the file besides its link. */
let answer: object
let asked: { url: string; body: Record<string, unknown> }[]
const resolved = () =>
  asked.filter(({ url }) => url.endsWith('resolver')).map(({ body }) => body)

beforeEach(() => {
  localStorage.clear()
  localStorage.setItem('finder-motor-remux', '1')
  localStorage.setItem('finder-motor', '1')
  head = mkv('S_TEXT/ASS')
  running = true
  asked = []
  answer = { selfSufficient: true }
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    if (url.startsWith(MOTOR)) {
      const path = url.slice(MOTOR.length)
      asked.push({ url: path, body: {} })
      if (!running) throw new TypeError('refused')
      if (path === 'filmes')
        return Response.json({
          service: 'filmes-motor',
          ready: true,
          remux: true,
        })
      if (!path.startsWith('proxy/') || !head)
        return new Response(null, { status: 404 })
      return new Response(head, {
        status: 206,
        headers: { 'content-range': `bytes 0-1/${head.length}` },
      })
    }
    const body = JSON.parse(
      (init?.body as string | undefined) ?? '{}',
    ) as Record<string, unknown>
    asked.push({ url, body })
    if (!url.endsWith('resolver'))
      return Response.json({ position: 90_000, revisions: [1] })
    const next = (body.failedFiles as string[]).includes(A) ? 2 : 1
    return Response.json({
      next,
      fileId: next === 1 ? A : B,
      url: `https://link.example/${next}.mkv`,
      audio: ['pt-BR'],
      sources: [1, 2],
      ...(next === 1 ? answer : { remux: true }),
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
  ['a text the page does not draw', () => mkv('S_TEXT/ASS', 'S_TEXT/UTF8')],
  ['a file nobody could read', () => undefined],
])('%s sends the file to the Motor', async (_, read) => {
  head = read()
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

/** A film that plays for 3 seconds and then stands still, with `ahead` seconds
 * of it held, more by `arrives` each second. */
async function standsStill(ahead: number, arrives = 0) {
  vi.useFakeTimers()
  Object.assign(HTMLMediaElement, { HAVE_METADATA: 1, HAVE_FUTURE_DATA: 3 })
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
  screen.film.goes = screen.film.picture = screen.film.sound = false
  const load = vi.spyOn(video, 'load')
  let end = video.currentTime + ahead
  Object.defineProperties(video, {
    readyState: { value: 2 },
    buffered: { value: { length: 1, start: () => 0, end: () => end } },
  })
  for (let second = 0; second < 20; second++) {
    end += arrives
    await act(() => screen.run(1000))
  }
  return { result, load }
}

it('a picture that stands still with the film at hand goes on through the Motor from the same second', async () => {
  const { result } = await standsStill(30)
  expect(result.current.source).toMatchObject(motorPlays)
  expect(result.current.fileStart().time).toBeCloseTo(93, 0)
  expect(resolved()).toHaveLength(1)
})

it('a slow download stays on the file', async () => {
  const { result, load } = await standsStill(0, 0.04)
  expect(result.current.source).toMatchObject({ url: LINK, fileId: A })
  expect(load).not.toHaveBeenCalled()
})

it('a download that stopped is asked for again as before, and not of the Motor', async () => {
  const { result, load } = await standsStill(0)
  expect(result.current.source).toMatchObject({ url: LINK, fileId: A })
  expect(load).toHaveBeenCalledTimes(1)
  expect(asked.some(({ url }) => url.startsWith('hlsv2/'))).toBe(false)
})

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
