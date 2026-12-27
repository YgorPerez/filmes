// @vitest-environment happy-dom
// "Só estes" of the audio she accepts, on the site (#3937): what starts by
// itself is in one of her languages, in their order.
import { usePlayer, type FilmPlayerProps } from '@filmes/finder/web-player'
import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vite-plus/test'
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
            .flatMap((code) => left.filter((f) => f.audio[0] === code))
            .at(0)
        : left[0]
    if (!found) return Response.json({ error: 'no_source' }, { status: 404 })
    return Response.json({
      ...found,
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

it('a source or a language she picks herself is not limited', async () => {
  files = ['pt-BR', 'hi']
  const props = propsOf(['pt-BR'])
  const { result } = renderHook(() => usePlayer(props, () => {}))
  await act(() => result.current.play(1, false, 'error', true))
  expect(result.current.source?.next).toBe(2)
  expect(asked.at(-1)).not.toHaveProperty('acceptedAudio')
})
