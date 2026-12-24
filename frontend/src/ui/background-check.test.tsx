// @vitest-environment happy-dom
// When the page asks for the Conferência do arquivo (#3318), and what it does
// with the answer. What the check itself does is the server's.
import { useOpeningCheck, usePlayer } from '@filmes/finder/web-player'
import { act, cleanup, render, renderHook } from '@testing-library/react'
import { useEffect } from 'react'
import { afterEach, beforeEach, expect, it, vi } from 'vite-plus/test'
import { film as sample } from './film-props.fixture'

const [LAST, OTHER, ALONE] = ['a', 'b', 'c'].map((id) => id.repeat(64)) as [
  string,
  string,
  string,
]
type Body = Record<string, unknown> & {
  film: string
  episodeId?: string
  preferredFile?: string
}
type Asked = { url: string; body: Body; signal?: AbortSignal | null }

let asked: Asked[]
/** The answers the test holds back, in the order they were asked. */
let answers: ((found: object, status?: number) => Promise<void>)[]
let source: object
let resolving: Promise<unknown> | undefined
/** What the server knows by now to play by itself. */
let known: string | undefined
let titles = 0
/** The page's memory outlives a test: each has a title of its own. */
let film: typeof sample

const checks = () => asked.filter(({ url }) => url.endsWith('/conferir'))
const HOUR = 3_600_000

beforeEach(() => {
  localStorage.clear()
  film = { ...sample, film: `tt91${String(++titles).padStart(5, '0')}` }
  asked = []
  answers = []
  known = undefined
  resolving = undefined
  source = { nextEpisode: undefined }
  vi.useFakeTimers()
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    const body = JSON.parse((init?.body as string) ?? '{}') as Body
    asked.push({ url, body, signal: init?.signal })
    if (url.includes('127.0.0.1')) throw new TypeError('refused')
    if (url.endsWith('/conferir'))
      return new Promise<Response>((resolve, reject) => {
        init?.signal?.addEventListener('abort', () =>
          reject(new DOMException('', 'AbortError')),
        )
        answers.push((found, status = 200) =>
          act(async () => resolve(Response.json(found, { status }))),
        )
      })
    if (!url.endsWith('/resolver'))
      return Response.json({ position: 620_000, revisions: [1] })
    await resolving
    const fileId = known ?? LAST
    return Response.json({
      url: `https://link.example/${fileId[0]}`,
      fileId,
      selfSufficient: fileId === known || undefined,
      next: 1,
      sources: [1, 2],
      sourceDetails: [LAST, OTHER].map((id, index) => ({
        next: index + 1,
        fileId: id,
        audio: ['pt-BR'],
      })),
      audio: ['pt-BR'],
      ...source,
    })
  })
})
afterEach(() => {
  cleanup()
  delete document.documentElement.dataset.finderExtension
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms))

function open(props = film) {
  const video = document.createElement('video')
  Object.defineProperties(video, {
    readyState: { value: 0, writable: true },
    duration: { value: 6000 },
  })
  const { result, unmount } = renderHook(() => usePlayer(props, () => {}))
  let leave: (() => void) | undefined
  return {
    player: () => result.current,
    video,
    play: () => act(() => result.current.play(0)),
    /** The first frame of what plays. */
    show: () =>
      act(async () => {
        leave = result.current.attach(video)
        Object.assign(video, { readyState: 4 })
        result.current.loaded(video)
        result.current.recovered()
      }),
    leave: () =>
      act(async () => {
        leave?.()
        unmount()
      }),
  }
}

const episode = (number: number) => ({
  episodeId: `${film.film}0${number}`,
  season: 1,
  episode: number,
  code: `T1E${number}`,
})
const following = (number: number) => {
  const { episodeId, season, code } = episode(number)
  return { episode: episodeId, season, number, code, title: 'Cais' }
}

it('checks the title once its page has been open for 1 s, as the play would ask', async () => {
  const page = open()
  await pass(999)
  expect(checks()).toHaveLength(0)
  await pass(1)
  expect(checks()).toHaveLength(1)
  expect(checks()[0]!.url).toBe('/api/tv/conferir')
  await answers[0]!({})
  await page.play()
  const play = asked.find(({ url }) => url.endsWith('/resolver'))!.body
  const { failedFiles, ...check } = checks()[0]!.body
  expect(failedFiles).toEqual([])
  expect(play).toMatchObject(check)
  expect(check).toMatchObject({
    film: film.film,
    browser: true,
    audio: 'pt-BR',
    maxResolution: 1080,
    capabilities: { extension: false },
  })
})

it('a page left before 1 s asks nothing', async () => {
  await open().leave()
  await pass(5000)
  expect(checks()).toHaveLength(0)
})

it('the shared Casa page asks at its own address, for who watches', async () => {
  const viewers = [
    { person: 'bruno', name: 'Bruno' },
    { person: 'iara', name: 'Iara' },
  ]
  open({ ...film, shared: { session: 'evening', viewers } })
  await pass(1000)
  expect(checks()[0]).toMatchObject({
    url: '/api/casa/conferir',
    body: { session: 'evening', attendees: ['bruno', 'iara'] },
  })
})

it('the tap does not wait for the check, does not end it, and does not ask again', async () => {
  const page = open()
  await pass(1000)
  await page.play()
  await page.show()
  expect(page.player().source?.fileId).toBe(LAST)
  expect(checks()).toHaveLength(1)
  expect(checks()[0]!.signal?.aborted).toBe(false)
  // From the first frame on nothing changes the file.
  await answers[0]!({ fileId: ALONE })
  await pass(HOUR)
  expect(page.player().source?.fileId).toBe(LAST)
  expect(checks()).toHaveLength(1)
})

it('a tap within the first second leaves the check for once the film plays', async () => {
  let resolved!: (value?: unknown) => void
  resolving = new Promise((resolve) => (resolved = resolve))
  const page = open()
  act(() => void page.player().play(0))
  await pass(3000)
  expect(checks()).toHaveLength(0)
  await act(async () => resolved())
  expect(checks()).toHaveLength(0)
  await page.show()
  expect(checks()).toHaveLength(1)
  // A pause and a new start are no reason to ask again.
  await answers[0]!({})
  await act(async () => page.player().recovered())
  expect(checks()).toHaveLength(1)
})

it('a file that plays by itself is on the screen: nothing is checked', async () => {
  known = ALONE
  const page = open()
  await page.play()
  await page.show()
  await pass(5000)
  expect(checks()).toHaveLength(0)
})

it('an answer holds for a while, with a file or without one; a failure does not', async () => {
  const again = async () => {
    const page = open()
    await pass(1000)
    return page
  }
  let page = await again()
  await answers[0]!({ error: 'provider_unavailable' }, 502)
  await page.leave()
  page = await again()
  expect(checks()).toHaveLength(2)
  await answers[1]!({})
  await page.leave()
  page = await again()
  expect(checks()).toHaveLength(2)
  await page.leave()
  // Another language is another question.
  page = open({
    ...film,
    profile: { ...film.profile, preferredAudioLanguage: 'de' },
  })
  await pass(1000)
  expect(checks()).toHaveLength(3)
  await answers[2]!({ fileId: ALONE })
  await page.leave()
  await pass(HOUR)
  await again()
  expect(checks()).toHaveLength(4)
})

it('leaving the page ends the request, and the next visit asks again', async () => {
  const page = open()
  await pass(1000)
  await page.leave()
  expect(checks()[0]!.signal?.aborted).toBe(true)
  open()
  await pass(1000)
  expect(checks()).toHaveLength(2)
  // Leaving the site unmounts nothing.
  act(() => void window.dispatchEvent(new Event('pagehide')))
  expect(checks()[1]!.signal?.aborted).toBe(true)
})

it('during an Episode the next one is checked, once, after this one', async () => {
  source = { nextEpisode: following(2) }
  const page = open({ ...film, episode: episode(1) })
  // An Episode's player is there only to play: its page checks it.
  await pass(5000)
  expect(checks()).toHaveLength(0)
  await page.play()
  await page.show()
  expect(checks().map(({ body }) => body.episodeId)).toEqual([
    episode(1).episodeId,
  ])
  await answers[0]!({})
  expect(checks()).toHaveLength(2)
  expect(checks()[1]!.body).toMatchObject({
    film: film.film,
    episodeId: episode(2).episodeId,
    season: 1,
    episode: 2,
  })
  await answers[1]!({})
  await act(async () => page.player().recovered())
  await pass(2 * HOUR)
  await act(async () => page.player().recovered())
  expect(checks()).toHaveLength(2)
})

it('going on to the next Episode does not end its check', async () => {
  source = { nextEpisode: following(2), selfSufficient: true }
  let player!: ReturnType<typeof usePlayer>
  /** Each Episode's player is one of its own. */
  function Playing({ number }: { number: number }) {
    const own = usePlayer({ ...film, episode: episode(number) }, () => {})
    useEffect(() => {
      player = own
    })
    return null
  }
  const { rerender } = render(<Playing key={1} number={1} />)
  await act(() => player.play(0))
  await act(async () => player.recovered())
  expect(checks()).toHaveLength(1)
  rerender(<Playing key={2} number={2} />)
  await pass(0)
  expect(checks()[0]!.signal?.aborted).toBe(false)
})

it('a series page checks the Episode its main button plays, unless one was chosen', async () => {
  const main = { ...film, episode: episode(3) }
  const page = renderHook(
    ({ chosen }: { chosen: boolean }) => useOpeningCheck(main, chosen),
    { initialProps: { chosen: false } },
  )
  await pass(1000)
  expect(checks().map(({ body }) => body.episodeId)).toEqual([
    episode(3).episodeId,
  ])
  // The Episode's player joins the check, and the page stays.
  page.rerender({ chosen: true })
  const player = open(main)
  await player.play()
  await player.show()
  expect(checks()).toHaveLength(1)
  page.unmount()
  await pass(0)
  expect(checks()[0]!.signal?.aborted).toBe(false)
  await player.leave()
  expect(checks()[0]!.signal?.aborted).toBe(true)
})

it('a series page whose Episode was chosen already checks nothing', async () => {
  renderHook(() => useOpeningCheck({ ...film, episode: episode(3) }, true))
  await pass(5000)
  expect(checks()).toHaveLength(0)
})

it.each([
  [
    'the Extension',
    () => void (document.documentElement.dataset.finderExtension = '1.0'),
  ],
  [
    'a Motor that converted before',
    () => localStorage.setItem('finder-motor-remux', '1'),
  ],
])('with %s nothing is asked', async (_, given) => {
  given()
  source = { nextEpisode: following(2) }
  const page = open()
  await pass(1000)
  await page.play()
  await page.show()
  await pass(1000)
  expect(checks()).toHaveLength(0)
  expect(await page.player().trackCheck.ask()).toEqual({})
  expect(checks()).toHaveLength(0)
})

/** Watched until 10 min 20 s from a file that is not self-sufficient. */
async function watched(changes: object = {}) {
  const first = open()
  await first.play()
  await first.show()
  first.video.currentTime = 620
  await answers[0]!({})
  await first.leave()
  const key = Object.keys(localStorage).find((k) =>
    k.startsWith('finder:last:'),
  )!
  const last = JSON.parse(localStorage.getItem(key)!) as object
  localStorage.setItem(key, JSON.stringify({ ...last, ...changes }))
  await pass(HOUR)
  asked = []
  answers = []
}

it('resuming after the check answered starts the self-sufficient file, at the same minute', async () => {
  await watched()
  const again = open()
  await pass(1000)
  await answers[0]!({ fileId: ALONE })
  known = ALONE
  const shown: unknown[] = []
  await act(async () => {
    const playing = again.player().play(0)
    await playing
  })
  shown.push(again.player().source?.fileId)
  await again.show()
  expect(shown).toEqual([ALONE])
  expect(again.video.currentTime).toBe(620)
  // It never opened the link it had.
  expect(
    asked.filter(({ url }) => url.endsWith('/resolver')).at(0)?.body,
  ).toMatchObject({ failedFiles: [], preferredFile: LAST })
})

it('resuming after the check opens no link of a file that is not one', async () => {
  await watched()
  const again = open()
  await pass(1000)
  await answers[0]!({ fileId: ALONE })
  resolving = new Promise(() => {})
  act(() => void again.player().play(0))
  await pass(0)
  expect(again.player().source).toBeUndefined()
})

it('a file she picked stays, whatever the check answered', async () => {
  await watched({ picked: true })
  const again = open()
  await pass(1000)
  await answers[0]!({ fileId: ALONE })
  resolving = new Promise(() => {})
  await again.play()
  expect(again.player().source?.fileId).toBe(LAST)
})

it('says whether a check runs and what it answered, and gives one to wait for', async () => {
  const page = open()
  expect(page.player().trackCheck).toMatchObject({ running: false })
  expect(page.player().trackCheck.answer).toBeUndefined()
  await pass(1000)
  expect(page.player().trackCheck.running).toBe(true)
  // Asked meanwhile, it is the one that runs.
  const joined = page.player().trackCheck.ask()
  await answers[0]!({})
  expect(await joined).toEqual({})
  expect(page.player().trackCheck).toMatchObject({ running: false, answer: {} })
  // Asked by hand, a recent answer is no reason not to look again.
  let second!: Promise<unknown>
  await act(async () => void (second = page.player().trackCheck.ask()))
  expect(page.player().trackCheck.running).toBe(true)
  expect(checks()).toHaveLength(2)
  await answers[1]!({ error: 'provider_unavailable' }, 502)
  expect(await second).toEqual({ failed: true })
  expect(page.player().trackCheck.answer).toEqual({ failed: true })
})
