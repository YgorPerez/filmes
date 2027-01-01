// @vitest-environment happy-dom
// A gravação de cinema never plays by itself on the site (#4331): with nothing
// else left the player says so, and she picks one from the list.
import { usePlayer } from '@filmes/finder/web-player'
import {
  act,
  cleanup,
  render,
  renderHook,
  screen,
} from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vite-plus/test'
import { FailureOptions } from './failure-options'
import { film } from './film-props.fixture'

type Body = {
  from: number
  failedFiles: string[]
  expectedFile?: string
  manual?: boolean
  preferredFile?: string
  handPicked?: boolean
}
const id = (next: number) => String(next).repeat(64)

/** What each file is, in the server's order. */
let files: ('copy' | 'camera')[]
let asked: Body[]

/** The server: a recording opens only by hand (`cinema-recording.ts`). */
function answer(body: Body) {
  const sourceDetails = files.map((kind, at) => ({
    next: at + 1,
    fileId: id(at + 1),
    resolution: kind === 'camera' ? 1080 : 720,
    audio: ['pt-BR'],
    camera: kind === 'camera' || undefined,
  }))
  const list = { sources: sourceDetails.map((d) => d.next), sourceDetails }
  const left = sourceDetails.filter((d) => !body.failedFiles.includes(d.fileId))
  const found = body.manual
    ? sourceDetails.find((d) => d.next === body.from + 1)
    : (left.find((d) => body.handPicked && d.fileId === body.preferredFile) ??
      left.find((d) => !d.camera))
  if (!found)
    return Response.json(
      { error: 'no_source', cameraOnly: true, ...list },
      { status: 404 },
    )
  const { next, fileId, audio } = found
  const url = 'https://link.example/' + next
  return Response.json({ ...list, next, fileId, audio, url })
}

beforeEach(() => {
  localStorage.clear()
  asked = []
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    if (!url.endsWith('resolver'))
      return Response.json({ position: 0, revisions: [1] })
    const body = JSON.parse(init!.body as string) as Body
    asked.push(body)
    return answer(body)
  })
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

async function playing() {
  const { result } = renderHook(() => usePlayer(film, () => {}))
  await act(() => result.current.play(0))
  return {
    player: () => result.current,
    fails: () =>
      act(() => result.current.play(result.current.source!.next, true)),
  }
}

const ALONE =
  'Só achamos gravação de cinema deste título, com imagem e som piores. Ela só toca se você escolher.'

it('says that only recordings were found, and plays the one she picks', async () => {
  files = ['camera', 'camera']
  const { player } = await playing()
  expect(player().source).toBeUndefined()
  expect(player().failure).toMatchObject({ message: ALONE, refused: true })
  render(<FailureOptions player={player()} failure={player().failure!} />)
  const button = screen.getByRole('button', {
    name: 'Fonte 2 · 1080p · gravação de cinema',
  })
  await act(async () => button.click())
  expect(player().source).toMatchObject({ next: 2, manual: true })
  expect(asked.at(-1)).toMatchObject({ manual: true, expectedFile: id(2) })
})

it('stops at the recording after every copy failed', async () => {
  files = ['camera', 'copy', 'copy']
  const { player, fails } = await playing()
  expect(player().source?.next).toBe(2)
  await fails()
  expect(player().source?.next).toBe(3)
  await fails()
  expect(player().failure).toMatchObject({
    message:
      'Tentamos 2 fontes deste título e nenhuma abriu. Só resta gravação de cinema, com imagem e som piores. Ela só toca se você escolher.',
    recordings: [{ next: 1 }],
  })
  expect(asked.some((b) => b.expectedFile === id(1))).toBe(false)
})

/** She picked the recording, or only its `language`, watched some of it and
 * left. `kept` is what this browser had kept of it in another version. */
async function watched(kept: object = {}, language?: string) {
  const { result, unmount } = renderHook(() => usePlayer(film, () => {}))
  await act(() => result.current.chooseSource(1, language))
  const video = document.createElement('video')
  Object.defineProperties(video, {
    readyState: { value: 0, writable: true },
    duration: { value: 6000 },
  })
  let leave: (() => void) | undefined
  await act(async () => {
    leave = result.current.attach(video)
    // The reader confirms the recording actually played in Portuguese.
    if (language) result.current.fileStart().plays?.('pt-BR')
    Object.assign(video, { readyState: 4 })
    result.current.loaded(video)
    result.current.recovered()
  })
  video.currentTime = 620
  await act(async () => {
    leave?.()
    unmount()
  })
  const key = Object.keys(localStorage).find((k) =>
    k.startsWith('finder:last:'),
  )!
  const last = JSON.parse(localStorage.getItem(key)!) as object
  expect(last).toMatchObject({ picked: true })
  localStorage.setItem(key, JSON.stringify({ ...last, ...kept }))
  asked = []
}

it.each<[string, number, object, string?]>([
  ['she picked', 1, {}],
  ['that played by itself once', 2, { picked: undefined, byHand: undefined }],
  // Kept before the two were told apart: it may be only the language.
  ['kept as picked before this version', 2, { byHand: undefined }],
  ['in a language she picked', 2, {}, 'pt-BR'],
])(
  'opened again, a recording %s gives file %i',
  async (_, plays, kept, language) => {
    files = ['camera', 'copy']
    await watched(kept, language)
    const { player } = await playing()
    expect(player().source?.next).toBe(plays)
  },
)
