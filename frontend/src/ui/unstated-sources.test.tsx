// @vitest-environment happy-dom
// What the site goes on to after a file fails, among files whose listing
// names no language (#3778): only the server can tell theirs, before they play.
import { usePlayer, type FilmPlayerProps } from '@filmes/finder/web-player'
import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vite-plus/test'
import { film } from './film-props.fixture'

type Listed = {
  next: number
  fileId: string
  resolution: number
  audio: string[]
}
/** `has`: what the server finds in one that names no language. */
type File = Listed & { has?: string }

const file = (
  next: number,
  resolution: number,
  audio: string[],
  has?: string,
): File => ({ next, fileId: String(next).repeat(64), resolution, audio, has })
const german = (next: number, resolution: number) =>
  file(next, resolution, ['de'])
const unstated = (next: number, resolution: number, has?: string) =>
  file(next, resolution, [], has)

/** In the server's order. */
let files: File[]
let broken: Set<number>
/** The files asked for by name, which nobody reads before they play. */
let unread: number[]
let asked: Record<string, unknown>[]

/** What the server does with a play of its own: a file in her language or
 * found to have it, else one that nobody can tell. */
function firstOf(left: File[]) {
  const known = ({ audio, has }: File) => (has ? [has] : audio)
  return (
    left.find((f) => known(f).includes('de')) ??
    left.find((f) => !known(f).length) ??
    left[0]
  )
}

beforeEach(() => {
  localStorage.clear()
  broken = new Set()
  unread = []
  asked = []
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    if (!url.endsWith('resolver'))
      return Response.json({ position: 0, revisions: [1] })
    const body = JSON.parse(init!.body as string) as {
      failedFiles: string[]
      expectedFile?: string
      manual?: boolean
      list?: boolean
      exactQuality?: number
    }
    asked.push(body)
    const left = files.filter(
      (f) =>
        !body.failedFiles.includes(f.fileId) &&
        (!body.expectedFile || f.fileId === body.expectedFile),
    )
    const opens = body.expectedFile
      ? left[0]
      : firstOf(left.filter((f) => !broken.has(f.next)))
    if (body.manual && opens && !opens.audio.length) unread.push(opens.next)
    if (!opens || broken.has(opens.next))
      return Response.json({ error: 'no_source' }, { status: 404 })
    return Response.json({
      ...opens,
      audio: opens.has ? [opens.has] : opens.audio,
      url: 'https://link.example/' + opens.next,
      sources: files.map((f) => f.next),
      sourceDetails: files.map(
        ({ next, fileId, resolution, audio }): Listed => ({
          next,
          fileId,
          resolution,
          audio,
        }),
      ),
      originalAudio: ['de'],
    })
  })
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

const props: FilmPlayerProps = {
  ...film,
  film: 'tt9000600',
  profile: {
    ...film.profile,
    preferredAudioLanguage: 'original',
    maxResolution: 2160,
  },
}

async function playing(before = () => {}) {
  before()
  const { result } = renderHook(() => usePlayer(props, () => {}))
  await act(() => result.current.play(0))
  return {
    player: () => result.current,
    source: () => result.current.source!,
    fails: () =>
      act(() => result.current.play(result.current.source!.next, true)),
  }
}

it('goes on to the one without a language that ranks next, once the server has read it', async () => {
  files = [german(1, 2160), unstated(2, 2160, 'de'), german(3, 720)]
  const { source, fails } = await playing()
  await fails()
  expect(source()).toMatchObject({ next: 2, audio: ['de'] })
  await fails()
  expect(source().next).toBe(3)
  expect(unread).toEqual([])
})

it('tries those in her language that rank ahead of it first', async () => {
  files = [
    german(1, 2160),
    german(2, 2160),
    unstated(3, 1080, 'de'),
    german(4, 720),
  ]
  const { source, fails } = await playing()
  await fails()
  expect(source().next).toBe(2)
  await fails()
  expect(source().next).toBe(3)
  expect(unread).toEqual([])
})

it('plays none unread while one in her language is left, and one all the same when none is', async () => {
  files = [
    german(1, 2160),
    unstated(2, 2160, 'en'),
    unstated(3, 1080),
    german(4, 720),
    file(5, 720, ['en']),
  ]
  const { source, fails } = await playing()
  await fails()
  expect(source().next).toBe(4)
  await fails()
  expect(source().next).toBe(3)
  await fails()
  expect(unread).toEqual([])
})

it('checks unstated 4K audio first and opens the lower original only after consent', async () => {
  files = [unstated(1, 2160), unstated(2, 2160, 'de'), german(3, 1080)]
  const { player, source, fails } = await playing(() =>
    localStorage.setItem(
      'finder:quality:' + JSON.stringify(['home', 'bruno', 'tt9000600']),
      '2160',
    ),
  )
  expect(asked[0]).toMatchObject({ exactQuality: 2160 })
  expect(source()).toMatchObject({ next: 2, audio: ['de'] })
  broken.add(1)
  await fails()
  expect(source().next).toBe(2)
  expect(source().otherQuality).toBeUndefined()
  expect(player().pickedQuality).toBe(2160)
  expect(player().qualityOffer?.height).toBe(2160)
  expect(asked).not.toContainEqual(
    expect.objectContaining({ expectedFile: files[2].fileId }),
  )
  // The failed 4K file is still unavailable when automatic starts a new search.
  broken.add(2)
  await act(async () => player().qualityOffer!.accept())
  expect(asked.at(-1)).not.toHaveProperty('exactQuality')
  expect(player().pickedQuality).toBeUndefined()
  expect(source()).toMatchObject({ next: 3, audio: ['de'] })
  expect(source().otherQuality).toBeUndefined()
  expect(unread).toEqual([])
})
