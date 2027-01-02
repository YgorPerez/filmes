// @vitest-environment happy-dom
// A play whose file is known to play by itself in this browser (#3315): what
// the page tells the server of itself, and what it does with the answer.
import { usePlayer } from '@filmes/finder/web-player'
import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import {
  afterEach,
  beforeEach,
  expect,
  it,
  onTestFinished,
  vi,
} from 'vite-plus/test'
import { film } from './film-props.fixture'

type Body = Record<string, unknown> & { expectedFile?: string }
const [A, B] = ['a', 'b'].map((id) => id.repeat(64)) as [string, string]
const files = [A, B].map((fileId, index) => ({
  next: index + 1,
  fileId,
  resolution: 1080,
  audio: ['pt-BR', 'en'],
  addons: ['torrentio'],
}))

/** Every request of the page, by its last word. */
let asked: { url: string; path: string; body: Body }[]
/** The Motor answers at an address of this computer. */
const motorAsked = () => asked.some(({ url }) => url.includes('127.0.0.1'))
const resolved = () =>
  asked.filter(({ path }) => path === 'resolver').map(({ body }) => body)

beforeEach(() => {
  localStorage.clear()
  asked = []
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    const path = /\w+$/u.exec(url.split('?')[0]!)![0]
    const body = JSON.parse((init?.body as string) ?? '{}') as Body
    asked.push({ url, path, body })
    if (path !== 'resolver')
      return Response.json({ position: 0, revisions: [1] })
    const failed = body.failedFiles as string[]
    const file = files.find(({ fileId }) =>
      body.expectedFile
        ? fileId === body.expectedFile
        : !failed.includes(fileId),
    )
    if (!file) return Response.json({ error: 'no_source' }, { status: 404 })
    return Response.json({
      ...file,
      url: `https://link.example/${file.next}.mkv`,
      linkId: 'link' + file.next,
      download: 'D' + file.next,
      ...(file.fileId === A ? { selfSufficient: true } : { remux: true }),
      sources: [1, 2],
      sourceDetails: files,
    })
  })
  vi.spyOn(console, 'warn').mockImplementation(() => {})
})
afterEach(() => {
  cleanup()
  delete document.documentElement.dataset.finderExtension
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

async function open() {
  const { result } = renderHook(() => usePlayer(film, () => {}))
  await act(() => result.current.play(0))
  await waitFor(() => expect(result.current.source).toBeDefined())
  return () => result.current
}

it('plays the link at once, with no word to the converter or the Motor', async () => {
  const player = await open()
  expect(player().source).toMatchObject({
    fileId: A,
    url: 'https://link.example/1.mkv',
    file: 'https://link.example/1.mkv',
    container: 'direct',
    selfSufficient: true,
  })
  expect(asked.map(({ path }) => path)).not.toContain('conversao')
  expect(motorAsked()).toBe(false)
  expect(player().languageElsewhere).toBeUndefined()
})

it('says at each request whether the Extension is here, and never an MKV of a browser it does not know', async () => {
  const player = await open()
  const { capabilities } = resolved()[0]!
  expect(capabilities).toMatchObject({ extension: false })
  expect(
    (capabilities as { nativeContainers: string[] }).nativeContainers,
  ).not.toContain('mkv')
  document.documentElement.dataset.finderExtension = '1.0'
  await act(() => player().play(player().source!.next, true))
  expect(resolved().at(-1)).toMatchObject({ capabilities: { extension: true } })
})

it('says every codec the rule for these files knows by name, when the browser decodes it', async () => {
  const probe = vi
    .spyOn(HTMLMediaElement.prototype, 'canPlayType')
    .mockReturnValue('probably')
  onTestFinished(() => probe.mockRestore())
  await open()
  const { capabilities } = resolved()[0]!
  expect(capabilities).toMatchObject({
    video: expect.arrayContaining(['H.264', 'HEVC', 'AV1', 'VP9', 'VP8']),
    audio: expect.arrayContaining(['AC-3', 'E-AC-3', 'MP3', 'FLAC', 'Vorbis']),
  })
})

it('beside a Motor that converts, a Chromium says apart that it opens an MKV (#6014)', async () => {
  localStorage.setItem('finder-motor-remux', '1')
  const src = vi
    .spyOn(HTMLMediaElement.prototype, 'src', 'set')
    .mockImplementation(function (this: HTMLMediaElement) {
      queueMicrotask(() => this.dispatchEvent(new Event('loadeddata')))
    })
  onTestFinished(() => src.mockRestore())
  Object.assign(navigator, {
    userAgentData: { brands: [{ brand: 'Chromium' }] },
  })
  onTestFinished(() => void Reflect.deleteProperty(navigator, 'userAgentData'))
  await open()
  const { remux, capabilities } = resolved()[0]!
  expect(remux).toBe(true)
  expect(capabilities).toMatchObject({ opensMkv: true })
  // The order of the files goes by these.
  expect(
    (capabilities as { nativeContainers: string[] }).nativeContainers,
  ).not.toContain('mkv')
})

it('when it fails to play, the usual next source follows, and it is not tried again', async () => {
  const player = await open()
  await act(() => player().play(player().source!.next, true))
  await waitFor(() => expect(player().source?.fileId).toBe(B))
  expect(player().source?.selfSufficient).toBeUndefined()
  // The next one plays as before, by the Motor if there is one.
  expect(motorAsked()).toBe(true)
  await act(() => player().play(player().source!.next, true))
  await waitFor(() => expect(player().failure).toBeDefined())
  const opened = resolved().filter(
    ({ expectedFile, failedFiles }) =>
      expectedFile === A || !(failedFiles as string[]).includes(A),
  )
  expect(opened).toHaveLength(1)
})

it('names the file she picks, wherever the server ranks it now', async () => {
  const player = await open()
  await act(async () => void player().chooseSource(2))
  await waitFor(() => expect(resolved()).toHaveLength(2))
  expect(resolved().at(-1)).toMatchObject({ manual: true, expectedFile: B })
})
