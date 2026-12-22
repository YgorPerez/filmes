// @vitest-environment happy-dom
// A title that played from a Real-Debrid link starts from it again (#2889).
import { usePlayer, type FilmPlayerProps } from '@filmes/finder/web-player'
import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vite-plus/test'

const FILE = 'a'.repeat(64)
const film: FilmPlayerProps = {
  household: 'home',
  person: 'bruno',
  film: 'tt9000101',
  position: 0,
  profile: {
    preferredAudioLanguage: 'pt-BR',
    fallbackAudioLanguage: 'en',
    subtitleLanguage: 'pt-BR',
    subtitleFallbacks: [],
    autoplay: true,
    autoSkip: false,
    maxResolution: 1080,
    subtitlesOnlyWhenAudioDiffers: true,
    subtitleSize: 'medium',
    subtitleStyle: 'white',
    subtitleAutosync: true,
    subtitleEdge: 'outline',
    subtitleBackground: 0,
    subtitleFont: 'sans',
    subtitlePosition: 'bottom',
  },
}
const answer = (url: string) => ({
  url,
  fileId: FILE,
  next: 1,
  sources: [1, 2],
  sourceDetails: [
    { next: 1, fileId: FILE, audio: ['pt-BR'] },
    { next: 2, fileId: 'b'.repeat(64), audio: ['pt-BR'] },
  ],
  audio: ['pt-BR'],
})

type Body = Record<string, unknown>
let resolver: (body: Body) => Promise<Response> | Response
let saved: { position: number; revisions: number[] }
let asked: Body[]

beforeEach(() => {
  localStorage.clear()
  asked = []
  saved = { position: 0, revisions: [1] }
  resolver = () => Response.json(answer('https://link.example/first'))
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    const body = JSON.parse(init.body as string) as Body
    if (url.endsWith('posicao')) {
      if (typeof body.position === 'number')
        saved = {
          position: body.position,
          revisions: [saved.revisions[0]! + 1],
        }
      return Response.json(saved)
    }
    if (!url.endsWith('resolver')) return Response.json({})
    asked.push(body)
    return resolver(body)
  })
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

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
    /** The element shows the source's first frame. */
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

/** Plays the title, stops at `seconds` and leaves. */
async function watchedUntil(seconds: number, props = film) {
  const first = open(props)
  await first.play()
  await first.show()
  first.video.currentTime = seconds
  await first.leave()
  asked = []
}
const never = () => new Promise<Response>(() => {})

it('starts from the link at the place she left, before the server answers', async () => {
  await watchedUntil(620)
  let respond!: (response: Response) => void
  resolver = () => new Promise((resolve) => (respond = resolve))
  const again = open()
  await again.play()
  expect(again.player().source?.url).toBe('https://link.example/first')
  expect(again.player().pending).toBe(false)
  await again.show()
  expect(again.video.currentTime).toBe(620)
  expect(asked).toHaveLength(1)
  again.video.currentTime = 624
  await act(async () =>
    respond(Response.json(answer('https://link.example/second'))),
  )
  // The film goes on from the same link, with the list to choose from.
  expect(again.player().source).toMatchObject({
    url: 'https://link.example/first',
    sources: [1, 2],
  })
  expect(again.video.currentTime).toBe(624)
})

it('goes to the place another device left', async () => {
  await watchedUntil(620)
  saved = { position: 900_000, revisions: [9] }
  resolver = never
  const again = open()
  await again.play()
  await again.show()
  expect(again.video.currentTime).toBe(900)
})

it.each(['error', 'no frame in 10 s'])(
  'a dead link (%s) is searched for again, its file included',
  async (kind) => {
    await watchedUntil(620)
    resolver = never
    if (kind !== 'error') vi.useFakeTimers()
    const again = open()
    await again.play()
    resolver = () => Response.json(answer('https://link.example/second'))
    if (kind === 'error') await act(() => again.player().play(1, true))
    else await act(() => vi.advanceTimersByTimeAsync(10_000))
    expect(again.player().source?.url).toBe('https://link.example/second')
    expect(asked.at(-1)).toMatchObject({ failedFiles: [], preferredFile: FILE })
    expect(again.player().failure).toBeUndefined()
    await again.show()
    expect(again.video.currentTime).toBe(620)
  },
)

it('a refusal stops the film, and the link is forgotten', async () => {
  await watchedUntil(620)
  resolver = () => Response.json({ error: 'playback_off' }, { status: 403 })
  const again = open()
  await again.play()
  expect(again.player().source).toBeUndefined()
  expect(again.player().failure?.message).toContain('não está liberada')
  expect(localStorage.getItem('finder:links')).toBeNull()
})

it('a file Real-Debrid blocked gives way to another', async () => {
  await watchedUntil(620)
  const other = {
    ...answer('https://link.example/other'),
    fileId: 'c'.repeat(64),
  }
  resolver = ({ blocked }) =>
    (blocked as string[]).includes(FILE)
      ? Response.json(other)
      : Response.json({
          advance: {
            fileId: FILE,
            next: 1,
            remaining: 1,
            reason: 'file_restricted',
          },
        })
  const again = open()
  await again.play()
  expect(again.player().source?.url).toBe('https://link.example/other')
})

it('the film goes on while the server cannot be reached', async () => {
  await watchedUntil(620)
  resolver = () => Promise.reject(new TypeError('offline'))
  const again = open()
  await again.play()
  await again.show()
  expect(again.player().source?.url).toBe('https://link.example/first')
  expect(again.player().failure).toBeUndefined()
})

it('another audio preference, profile or an explicit choice searches', async () => {
  await watchedUntil(620)
  for (const props of [
    { ...film, person: 'ana' },
    { ...film, profile: { ...film.profile, preferredAudioLanguage: 'de' } },
  ]) {
    resolver = never
    const other = open(props)
    act(() => void other.player().play(0))
    expect(other.player().source).toBeUndefined()
    await other.leave()
  }
})
