// @vitest-environment happy-dom
// "Só estes" of the audio she accepts, on the site (#3937): what starts by
// itself is in one of her languages, in their order.
import { askLanguage } from '@filmes/finder/ask-language'
import { usePlayer, type FilmPlayerProps } from '@filmes/finder/web-player'
import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vite-plus/test'
import { SLOW_FILE, SLOW_LAST_FILE } from '../../test/slow-last-file'
import { film } from './film-props.fixture'

type Body = Record<string, unknown> & {
  failedFiles: string[]
  acceptedAudio?: string[]
  expectedFile?: string
  manual?: boolean
}
const id = (next: number) => String(next).repeat(64)

/** The language of each file, in the server's order. */
let files: string[]
let asked: Body[]
/** The files the page opened by name, side by side. */
const opened = () => asked.filter((b) => b.manual).map((b) => b.expectedFile)

beforeEach(() => {
  localStorage.clear()
  asked = []
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    if (!url.endsWith('resolver'))
      return Response.json({ position: 0, revisions: [1] })
    const body = JSON.parse(init!.body as string) as Body
    asked.push(body)
    const list = files.map((audio, at) => ({
      next: at + 1,
      fileId: id(at + 1),
      audio: audio ? [audio] : [],
    }))
    const left = list.filter((f) => !body.failedFiles.includes(f.fileId))
    const found = body.manual
      ? list.find((f) => f.next === Number(body.from) + 1)
      : body.acceptedAudio
        ? body.acceptedAudio
            .flatMap((code) =>
              left.filter(
                (f) => f.audio[0] === (code === 'original' ? 'ja' : code),
              ),
            )
            .at(0)
        : left[0]
    if (!found) {
      const asks =
        body.acceptedAudio &&
        askLanguage(left, {
          list: body.acceptedAudio,
          episode: body.episodeId !== undefined,
          tried: body.failedFiles.length,
        })
      return Response.json({ error: 'no_source', asks }, { status: 404 })
    }
    return Response.json({
      ...found,
      originalAudio: ['ja'],
      url: 'https://link.example/' + found.next,
      sources: list.map((f) => f.next),
      sourceDetails: list,
    })
  })
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

const propsOf = (audioLanguages: string[], only = true): FilmPlayerProps => ({
  ...film,
  profile: {
    ...film.profile,
    audioLanguages,
    onlyAudioLanguages: only,
    preferredAudioLanguage: audioLanguages[0]!,
    fallbackAudioLanguage: audioLanguages[1] ?? 'en',
  },
})

async function playing(props: FilmPlayerProps) {
  const { result } = renderHook(() => usePlayer(props, () => {}))
  await act(() => result.current.play(0))
  return {
    player: () => result.current,
    fails: () =>
      act(() => result.current.play(result.current.source!.next, true)),
  }
}

it.each([
  { name: 'here', files: ['pt-BR', 'hi', 'en', 'ja', 'it'] },
  { name: 'on the server', files: ['pt-BR', 'hi', 'en', '', 'it'] },
])(
  'goes on $name to her other languages in their order, and to no other',
  async (title) => {
    files = title.files
    const { player, fails } = await playing(propsOf(['pt-BR', 'it', 'en']))
    expect(asked[0]).toMatchObject({ acceptedAudio: ['pt-BR', 'it', 'en'] })
    await fails()
    expect(player().source?.next).toBe(5)
    await fails()
    expect(player().source?.next).toBe(3)
    await fails()
    expect(player().source?.next).toBe(3)
    expect(player().failure).toBeDefined()
    expect(opened()).not.toContain(id(2))
    expect(opened()).not.toContain(id(4))
  },
)

it('off, any language takes over as before and the server is told nothing', async () => {
  files = ['pt-BR', 'hi', 'ja']
  const { player, fails } = await playing(propsOf(['pt-BR', 'en'], false))
  await fails()
  expect(player().source?.next).toBe(2)
  expect(asked[0]).not.toHaveProperty('acceptedAudio')
})

it('says that only her languages were looked for', async () => {
  files = []
  const { player } = await playing(propsOf(['pt-BR']))
  expect(player().failure?.message).toContain('nos seus idiomas de áudio')
})

/** What the title has, as the player offers it. */
const offered = (player: ReturnType<typeof usePlayer>) =>
  player.failure?.languages?.map(({ label }) => label)

it('asks before another language plays, and plays the one she accepts for this viewing alone (#3940)', async () => {
  files = ['hi', 'en', 'en']
  const props = propsOf(['pt-BR'])
  const { result } = renderHook(() => usePlayer(props, () => {}))
  await act(() => result.current.play(0))
  expect(result.current.source).toBeUndefined()
  expect(result.current.failure?.message).toBe(
    'Não achamos este título com áudio em português. Quer assistir em outro idioma, só neste título?',
  )
  expect(offered(result.current)).toEqual(['Hindi', 'Inglês'])
  await act(async () => result.current.acceptLanguage('en'))
  expect(result.current.source?.next).toBe(2)
  // The next file is in it too, and then she is asked again.
  await act(() => result.current.play(2, true))
  expect(result.current.source?.next).toBe(3)
  await act(() => result.current.play(3, true))
  expect(result.current.failure?.message).toContain('em inglês ou português')
  expect(offered(result.current)).toEqual(['Hindi'])
  expect(opened()).not.toContain(id(1))
  // Closed, the title starts as the profile says.
  act(() => result.current.leave())
  await act(() => result.current.play(0))
  expect(result.current.source).toBeUndefined()
  expect(asked.at(-1)?.acceptedAudio).toEqual(['pt-BR'])
  expect(props.profile.audioLanguages).toEqual(['pt-BR'])
})

it('the server says once which other languages there are: the end does not ask it again (#5287)', async () => {
  files = ['pt-BR', 'hi']
  const { player, fails } = await playing(propsOf(['pt-BR']))
  await fails()
  expect(offered(player())).toEqual(['Hindi'])
  expect(asked).toHaveLength(2)
})

it('a list that ends here still asks the server for the other languages (#5287)', async () => {
  files = ['hi', 'pt-BR']
  const { player, fails } = await playing(propsOf(['pt-BR']))
  Object.assign(player().source!, { remaining: 0 })
  await fails()
  expect(offered(player())).toEqual(['Hindi'])
  expect(asked).toHaveLength(2)
})

it('files that name no language play once she accepts any', async () => {
  files = ['']
  const { player } = await playing(propsOf(['pt-BR']))
  expect(offered(player())).toEqual(['Assistir em outro idioma'])
  await act(async () => player().acceptLanguage())
  expect(player().source?.next).toBe(1)
  expect(asked.at(-1)).toMatchObject({ avoidAudio: 'pt-BR' })
})

it('the next episode asks again', async () => {
  files = ['en']
  const episode = (number: number) => ({
    ...propsOf(['pt-BR']),
    episode: {
      episodeId: 'tt000000' + number,
      season: 1,
      episode: number,
      code: 'T1E' + number,
    },
  })
  const first = await playing(episode(1))
  await act(async () => first.player().acceptLanguage('en'))
  expect(first.player().source?.next).toBe(1)
  const next = await playing(episode(2))
  expect(next.player().source).toBeUndefined()
  expect(next.player().failure?.message).toContain('só neste episódio')
})

it('a source or a language she picks herself is not limited', async () => {
  files = ['pt-BR', 'hi']
  const props = propsOf(['pt-BR'])
  const { result } = renderHook(() => usePlayer(props, () => {}))
  await act(() => result.current.play(1, false, 'error', true))
  expect(result.current.source?.next).toBe(2)
  expect(asked.at(-1)).not.toHaveProperty('acceptedAudio')
})

/** The server gives `answer` first, which is what it says of her last file when
 * one key was slow with it and another refused it. Then the English file. */
async function afterASlowLastFile(props: FilmPlayerProps, answer: Response) {
  const english = { next: 2, fileId: id(2), audio: ['en'] }
  const answers = [answer]
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    if (!url.endsWith('resolver'))
      return Response.json({ position: 0, revisions: [1] })
    asked.push(JSON.parse(init!.body as string) as Body)
    return (
      answers.shift() ??
      Response.json({
        ...english,
        url: 'https://link.example/2',
        sources: [1, 2],
        sourceDetails: [
          { next: 1, fileId: SLOW_FILE, resolution: 1080, audio: ['pt-BR'] },
          { ...english, resolution: 1080 },
        ],
      })
    )
  })
  return playing(props)
}
const lastFile = () => Response.json(SLOW_LAST_FILE, { status: 404 })

it('asks for another language after a last file that was only slow, and requests none before she takes it', async () => {
  const { player } = await afterASlowLastFile(propsOf(['pt-BR']), lastFile())
  expect(player().failure?.message).toBe(SLOW_LAST_FILE.asks.message)
  expect(offered(player())).toEqual(['Inglês'])
  expect(asked).toHaveLength(1)
  expect(player().source).toBeUndefined()
  await act(async () => player().acceptLanguage('en'))
  expect(asked).toHaveLength(2)
  expect(asked[1]).toMatchObject({ acceptedAudio: ['en', 'pt-BR'] })
  expect(player().source).toMatchObject({ next: 2, audio: ['en'] })
})

it('requests nothing more once she declines another language', async () => {
  const { player } = await afterASlowLastFile(propsOf(['pt-BR']), lastFile())
  await act(async () => player().dismissFailure())
  act(() => player().leave())
  expect(asked).toHaveLength(1)
  expect(player().source).toBeUndefined()
})

it('off, goes on by itself, and leaves the slow file out of the rest of the search', async () => {
  const { player, fails } = await afterASlowLastFile(
    propsOf(['pt-BR'], false),
    Response.json({
      next: 2,
      fileId: id(2),
      audio: ['en'],
      url: 'https://link.example/2',
      sources: [1, 2, 3],
      remaining: 1,
      failures: SLOW_LAST_FILE.failures,
    }),
  )
  expect(player().source?.next).toBe(2)
  expect(player().failure).toBeUndefined()
  await fails()
  expect(asked[1]!.failedFiles).toEqual([id(2), SLOW_FILE])
})

it('a source she picked is not replaced when it was only slow', async () => {
  const { asks: _, ...answer } = SLOW_LAST_FILE
  const { player } = await afterASlowLastFile(
    propsOf(['pt-BR'], false),
    Response.json({
      next: 2,
      fileId: id(2),
      audio: ['en'],
      url: 'https://link.example/2',
      sources: [1, 2],
      sourceDetails: [{ next: 1, fileId: SLOW_FILE, audio: ['pt-BR'] }],
    }),
  )
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    if (!url.endsWith('resolver'))
      return Response.json({ position: 0, revisions: [1] })
    asked.push(JSON.parse(init!.body as string) as Body)
    return Response.json(answer, { status: 404 })
  })
  asked = []
  await act(() => player().play(0, false, 'error', true))
  expect(asked).toHaveLength(1)
  expect(asked[0]).toMatchObject({ manual: true, from: 0 })
  expect(player().source?.next).toBe(2)
  expect(player().failure?.message).toMatch(/^Fonte 1 não abriu./)
})

it('keeps original-only verification on a stalled source replacement', async () => {
  files = ['ja', 'ja', 'ja']
  const { player, fails } = await playing(propsOf(['original']))
  expect(player().source?.next).toBe(1)
  await fails()
  expect(player().source?.next).toBe(2)
  expect(asked.at(-1)).toMatchObject({
    acceptedAudio: ['original'],
    failedFiles: [id(1)],
  })
})
