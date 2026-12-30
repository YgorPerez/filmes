// @vitest-environment happy-dom
// The player over the whole screen, from its loading screen on (#3779).
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react'
import {
  afterEach,
  beforeAll,
  beforeEach,
  expect,
  it,
  onTestFinished,
  vi,
} from 'vite-plus/test'
import { profile, storyPlayer } from './player.fixture'
import { film } from './film-props.fixture'
import { FilmPlayer } from './film-watch'

// The player is a file of its own, which the first play fetches. On a busy
// machine that took longer than a query waits.
beforeAll(() => import('./finder-player'))

const PILL = 'Toque para tela cheia'
const SOURCE = {
  url: 'https://link.example/film.mp4',
  fileId: 'a'.repeat(64),
  next: 1,
  sources: [1],
}

/** A phone the test turns: what the page asks of it, and who listens. */
let landscape: boolean
let turns: Set<() => void>
const holds = (query: string) =>
  query.split(' and ').every((part) => {
    if (part === '(orientation: landscape)') return landscape
    if (part === '(orientation: portrait)') return !landscape
    return part === '(pointer: coarse)' || part.startsWith('(max-width')
  })
const turn = (sideways: boolean) =>
  act(async () => {
    landscape = sideways
    for (const heard of turns) heard()
  })

/** The browser's full screen: `refuses` as one that wants a tap first. */
let whole: Element | null
let refuses: boolean
const change = (to: Element | null) => {
  whole = to
  document.dispatchEvent(new Event('fullscreenchange'))
}

let requests: RequestInit[]
let answer: (source: object, init?: ResponseInit) => Promise<void>

beforeEach(() => {
  requests = []
  localStorage.clear()
  landscape = false
  turns = new Set()
  vi.stubGlobal('matchMedia', (query: string) => ({
    get matches() {
      return holds(query)
    },
    addEventListener(
      _: string,
      heard: () => void,
      on?: { signal?: AbortSignal },
    ) {
      turns.add(heard)
      on?.signal?.addEventListener('abort', () => turns.delete(heard))
    },
    removeEventListener: (_: string, heard: () => void) => turns.delete(heard),
  }))
  whole = null
  refuses = false
  Object.defineProperties(document, {
    fullscreenEnabled: { value: true, configurable: true },
    fullscreenElement: { get: () => whole, configurable: true },
    exitFullscreen: {
      value: async () => change(null),
      configurable: true,
    },
  })
  Object.defineProperty(window.screen, 'orientation', {
    value: { lock: async () => {}, unlock() {} },
    configurable: true,
  })
  HTMLElement.prototype.requestFullscreen = async function (this: HTMLElement) {
    if (refuses) throw new TypeError('Permissions check failed')
    change(this)
  }
  vi.stubGlobal('fetch', (url: string, init?: RequestInit) => {
    if (url.endsWith('posicao'))
      return Promise.resolve(Response.json({ position: 0, revisions: [1] }))
    const { list } = JSON.parse((init?.body as string) ?? '{}') as {
      list?: boolean
    }
    if (!url.endsWith('resolver') || list)
      return Promise.resolve(Response.json({ subtitles: [], sources: [] }))
    if (init) requests.push(init)
    return new Promise<Response>((resolve) => {
      answer = (source, init) =>
        act(async () => resolve(Response.json(source, init))) as Promise<void>
    })
  })
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  Reflect.deleteProperty(HTMLElement.prototype, 'requestFullscreen')
  for (const name of ['Enabled', 'Element'])
    Reflect.deleteProperty(document, 'fullscreen' + name)
  Reflect.deleteProperty(document, 'exitFullscreen')
  Reflect.deleteProperty(window.screen, 'orientation')
})

const open = async () => {
  render(<FilmPlayer {...film} />)
  fireEvent.click(screen.getByRole('button', { name: 'Assistir filme' }))
  await screen.findByText('Procurando fonte')
}
const picture = () => screen.findByLabelText('Reprodução do filme')
const expanded = () => document.querySelector('[data-expanded]')
const pill = () => screen.queryByRole('button', { name: PILL })

/** The film's first frame shows, and it plays or not. */
async function show(paused: boolean) {
  const video = (await picture()) as HTMLVideoElement
  Object.defineProperties(video, {
    readyState: { value: 4, configurable: true },
    paused: { value: paused, configurable: true, writable: true },
  })
  await act(async () => {
    fireEvent(video, new Event('loadedmetadata'))
    fireEvent(video, new Event(paused ? 'pause' : 'play'))
    fireEvent(video, new Event('loadeddata'))
  })
  await waitFor(() =>
    expect(document.querySelector('[data-cut-area]')).toBeNull(),
  )
  return video
}

it('Tela cheia on the loading screen is kept as the source arrives', async () => {
  await open()
  fireEvent.click(await screen.findByRole('button', { name: 'Tela cheia' }))
  await screen.findByRole('button', { name: 'Sair da tela cheia' })
  await answer(SOURCE)
  const video = await picture()
  expect(whole?.isConnected).toBe(true)
  expect(whole?.contains(video)).toBe(true)
})

/** Real-Debrid blocked the title's one file: the search ends there. */
const BLOCKED = {
  advance: {
    next: 1,
    fileId: SOURCE.fileId,
    remaining: 0,
    reason: 'file_restricted',
  },
}

it('a search that fails in full screen is told there, and looks again there (#3777)', async () => {
  await open()
  fireEvent.click(await screen.findByRole('button', { name: 'Tela cheia' }))
  await answer(BLOCKED)
  const again = await screen.findByRole('button', {
    name: 'Buscar novas fontes',
  })
  expect(whole?.isConnected).toBe(true)
  expect(whole?.contains(screen.getByRole('alert'))).toBe(true)
  fireEvent.click(again)
  await screen.findByText('Buscando novas fontes')
  expect(whole?.contains(document.querySelector('[data-cut-area]'))).toBe(true)
  await answer({ sources: [2], sourceDetails: [{ next: 2, fileId: 'new' }] })
  await answer({ ...SOURCE, next: 2, fileId: 'new', sources: [2] })
  expect(whole?.contains(await picture())).toBe(true)
})

it('Voltar on what failed leaves full screen, where there is no ×, and the page has only the × (#3777, #3941)', async () => {
  await open()
  fireEvent.click(await screen.findByRole('button', { name: 'Tela cheia' }))
  await answer(BLOCKED)
  const failed = await screen.findByRole('alert')
  const close = () => screen.queryByRole('button', { name: 'Fechar o player' })
  expect(close()).toBeNull()
  const back = screen.getByRole('button', { name: 'Voltar' })
  await act(async () => fireEvent.click(back))
  expect(whole).toBeNull()
  expect(failed.isConnected).toBe(true)
  expect(screen.queryByRole('button', { name: 'Voltar' })).toBeNull()
  fireEvent.click(close()!)
  expect(document.querySelector('[data-player]')).toBeNull()
})

it('Mais opções leaves the whole screen for the list in the page (#3777)', async () => {
  refuses = true
  await open()
  await turn(true)
  await answer(SOURCE)
  const video = await show(false)
  expect(expanded()).not.toBeNull()
  await act(async () => fireEvent(video, new Event('error')))
  const more = await screen.findByRole('button', { name: 'Mais opções' })
  expect(expanded()?.contains(more)).toBe(true)
  // Nothing covers what failed.
  expect(pill()).toBeNull()
  await act(async () => fireEvent.click(more))
  expect(expanded()).toBeNull()
  expect(
    document.activeElement?.contains(
      screen.getByRole('button', { name: 'Fonte 1' }),
    ),
  ).toBe(true)
  expect(screen.queryByRole('button', { name: 'Mais opções' })).toBeNull()
})

it('the focus on Tela cheia goes on to the film’s', async () => {
  await open()
  const button = screen.getByRole('button', { name: 'Tela cheia' })
  button.focus()
  fireEvent.click(button)
  await answer(SOURCE)
  await show(false)
  expect(document.activeElement?.getAttribute('aria-label')).toBe(
    'Sair da tela cheia',
  )
})

it('turned sideways while it loads, the player goes whole', async () => {
  await open()
  await turn(true)
  expect(whole?.contains(document.querySelector('[data-player]'))).toBe(true)
  expect(expanded()).toBeNull()
  expect(pill()).toBeNull()
  await turn(false)
  expect(whole).toBeNull()
})

it('a refused turn fills the page, asks for one tap, and stays as the source arrives', async () => {
  refuses = true
  await open()
  await turn(true)
  expect(expanded()).not.toBeNull()
  expect(pill()).not.toBeNull()
  await answer(SOURCE)
  const video = await picture()
  expect(expanded()?.contains(video)).toBe(true)
  // The tap is what the browser wanted.
  refuses = false
  await act(async () => fireEvent.click(pill()!))
  expect(whole?.contains(video)).toBe(true)
  expect(expanded()).toBeNull()
  expect(pill()).toBeNull()
})

it('the pill goes by itself after 5 s, and with what it asks about', async () => {
  refuses = true
  await open()
  vi.useFakeTimers()
  await turn(true)
  await act(() => vi.advanceTimersByTimeAsync(4900))
  expect(pill()).not.toBeNull()
  await act(() => vi.advanceTimersByTimeAsync(500))
  expect(pill()).toBeNull()
  expect(expanded()).not.toBeNull()

  await turn(false)
  expect(expanded()).toBeNull()
  await turn(true)
  expect(pill()).not.toBeNull()
  await act(async () => fireEvent.keyDown(document.body, { key: 'Escape' }))
  expect(expanded()).toBeNull()
  expect(pill()).toBeNull()
})

it('a refused press of Tela cheia fills the page with no pill', async () => {
  refuses = true
  await open()
  await act(async () =>
    fireEvent.click(screen.getByRole('button', { name: 'Tela cheia' })),
  )
  expect(expanded()).not.toBeNull()
  expect(pill()).toBeNull()
})

it('turned sideways, a playing film goes whole and a paused one stays', async () => {
  await open()
  await answer(SOURCE)
  const video = await show(true)
  await turn(true)
  expect(whole).toBeNull()
  expect(expanded()).toBeNull()
  await turn(false)
  Object.assign(video, { paused: false })
  await turn(true)
  expect(whole?.contains(video)).toBe(true)
})

it('a source that changes under a paused film stays where it is as the phone turns', async () => {
  await open()
  await answer({ ...SOURCE, sources: [1, 2] })
  const video = await show(true)
  await act(async () => fireEvent(video, new Event('error')))
  await waitFor(() =>
    expect(document.querySelector('[data-cut-area]')).not.toBeNull(),
  )
  await turn(true)
  expect(whole).toBeNull()
  expect(expanded()).toBeNull()
})

it('where only a video goes full screen, the player fills the page as it loads, with nothing to tap for', async () => {
  Object.defineProperty(document, 'fullscreenEnabled', { value: false })
  await open()
  await turn(true)
  expect(whole).toBeNull()
  expect(expanded()).not.toBeNull()
  expect(pill()).toBeNull()
})

/** Over the film in full screen, she picks what `pick` does, and it fails. */
async function failTheSwitch(pick = anotherFonte) {
  await open()
  fireEvent.click(await screen.findByRole('button', { name: 'Tela cheia' }))
  await answer({
    ...SOURCE,
    sources: [1, 2],
    sourceDetails: [
      { next: 1, fileId: SOURCE.fileId, audio: ['de'] },
      { next: 2, fileId: 'b'.repeat(64), audio: ['fr'] },
    ],
  })
  const video = await show(false)
  await pick()
  vi.useFakeTimers()
  await answer({ error: 'invalid_key' }, { status: 401 })
  return video
}

const choose = (name: RegExp) =>
  act(async () => fireEvent.click(await screen.findByRole('radio', { name })))
async function anotherFonte() {
  fireEvent.click(screen.getByRole('button', { name: /^Qualidade/u }))
  fireEvent.click(
    await screen.findByRole('button', { name: /^Ver todas as fontes/u }),
  )
  await choose(/francês/iu)
}
async function anotherVoice() {
  fireEvent.click(screen.getByRole('button', { name: 'Voz' }))
  await choose(/francês/iu)
}

const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms))

it('a change of source that fails is told once over the film, in full screen too, and then under it (#3777)', async () => {
  const video = await failTheSwitch()
  const said = screen.getByRole('alert')
  expect(whole?.contains(said)).toBe(true)
  expect(video.isConnected).toBe(true)
  // The way on is with it.
  const casa = () => screen.getAllByRole('link', { name: 'Abrir a Casa' })
  expect(casa()).toHaveLength(1)
  expect(whole?.contains(casa()[0]!)).toBe(true)
  const words = said.textContent!
  expect(screen.getAllByText(words)).toHaveLength(1)
  await pass(9000)
  // It was heard already: the page only keeps it.
  expect(screen.queryByRole('alert')).toBeNull()
  expect(whole?.contains(screen.getByText(words))).toBe(false)
  expect(casa()).toHaveLength(1)
})

it('what failed over the film stays while the focus is on its way on (#3777)', async () => {
  await failTheSwitch()
  const casa = screen.getByRole('link', { name: 'Abrir a Casa' })
  casa.focus()
  await pass(30_000)
  expect(casa.isConnected).toBe(true)
  casa.blur()
  await pass(9000)
  expect(casa.isConnected).toBe(false)
})

it('with Voz open, what failed is told there and not over the film as well (#3777)', async () => {
  await failTheSwitch(anotherVoice)
  const said = screen.getByRole('alert')
  expect(said.closest('dialog')).not.toBeNull()
  expect(whole?.contains(said)).toBe(true)
  // The page keeps the way on.
  expect(
    whole?.contains(screen.getByRole('link', { name: 'Abrir a Casa' })),
  ).toBe(false)
})

it('opens only attached HLS sources, including a replacement and a fresh retry', async () => {
  const { default: FinderPlayer } = await import('./finder-player')
  const open = (url: string) => (
    <FinderPlayer
      film="tt9000101"
      player={storyPlayer}
      profile={profile}
      wait={{
        setCut: () => undefined,
        show: () => undefined,
        over: () => undefined,
        leave: () => undefined,
      }}
      source={{ ...SOURCE, url }}
    />
  )
  const first = 'https://example.invalid/first.m3u8'
  const second = 'https://example.invalid/second.m3u8'
  const targets: unknown[] = []
  const dispatch = Reflect.get(EventTarget.prototype, 'dispatchEvent')
  // Video.js emits sourcechange synchronously on the adapter. A render
  // abandoned before commit has no video target and must never get a URL.
  const events = vi
    .spyOn(EventTarget.prototype, 'dispatchEvent')
    .mockImplementation(function (this: EventTarget, event: Event) {
      if (event.type === 'sourcechange' && 'engine' in this && 'target' in this)
        targets.push(this.target)
      return dispatch.call(this, event)
    })
  onTestFinished(() => events.mockRestore())
  const view = render(open(first))
  await waitFor(() =>
    expect(view.container.querySelector('video')?.src).toBe(first),
  )
  const video = view.container.querySelector('video')!
  expect(targets[0]).toBe(video)
  targets.length = 0
  view.rerender(open(first))
  expect(targets).toHaveLength(0)
  view.rerender(open(second))
  await waitFor(() => expect(video.src).toBe(second))
  expect(targets[0]).toBe(video)
  targets.length = 0
  view.unmount()
  expect(video.isConnected).toBe(false)
  expect(targets).toHaveLength(0)
  const retry = render(open(second))
  await waitFor(() =>
    expect(retry.container.querySelector('video')?.src).toBe(second),
  )
  expect(targets[0]).toBe(retry.container.querySelector('video'))
})

async function openEpisode(onlyAudioLanguages: boolean) {
  landscape = true
  render(
    <FilmPlayer
      {...film}
      episode={{ episodeId: 'tt1', season: 2, episode: 1, code: 'T2E1' }}
      profile={{
        ...film.profile,
        maxResolution: 2160,
        preferredAudioLanguage: 'original',
        audioLanguages: ['original'],
        onlyAudioLanguages,
      }}
    />,
  )
  await screen.findByText('Procurando fonte')
}

it.each([
  { early: true, restricted: true },
  { early: false, restricted: true },
  { early: true, restricted: false },
  { early: false, restricted: false },
])(
  'mounts 4K in a second original (early: $early, restricted: $restricted)',
  async ({ early, restricted }) => {
    await openEpisode(restricted)
    const first = answer
    const hd = {
      next: 1,
      fileId: SOURCE.fileId,
      resolution: 1080,
      audio: ['en'],
    }
    const uhd = {
      next: 2,
      fileId: 'b'.repeat(64),
      resolution: 2160,
      codec: 'hevc',
      audio: ['en'],
      audioEvidence: 'confirmed',
    }
    const source = {
      ...SOURCE,
      selfSufficient: true,
      proxy: '/proxy',
      audio: ['en'],
      originalAudio: ['ja', 'en'],
      sources: [1, 2, 3],
      sourceDetails: [
        hd,
        uhd,
        { next: 3, fileId: 'c'.repeat(64), resolution: 720, audio: ['ja'] },
      ],
    }
    if (!early) await first(source)
    expect(document.querySelector('video')?.src).toBe(
      early ? undefined : SOURCE.url,
    )
    fireEvent.click(await screen.findByRole('button', { name: /^Qualidade/u }))
    await choose(/4K/u)
    await waitFor(() => expect(answer).not.toBe(first))
    expect(requests[0]?.signal?.aborted).toBe(true)
    const request = JSON.parse(requests.at(-1)?.body as string) as unknown
    expect(request).toMatchObject({
      exactQuality: 2160,
      maxResolution: 2160,
    })
    const url = 'https://link.example/uhd.mp4'
    await answer({ ...source, ...uhd, url })
    if (early) await first(source)
    await waitFor(() => expect(document.querySelector('video')?.src).toBe(url))
    expect(screen.queryByRole('alert')).toBeNull()
  },
)

const uncertain = {
  ...SOURCE,
  selfSufficient: true,
  proxy: '/proxy',
  audio: ['en'],
  originalAudio: ['en'],
  sourceDetails: [
    {
      next: 1,
      fileId: SOURCE.fileId,
      resolution: 2160,
      codec: 'hevc',
      audio: ['en'],
      ambiguousAudio: true,
      assumedAudio: true,
      audioEvidence: 'advertised',
    },
  ],
}

async function inspectEpisode(restricted: boolean, mounted = false) {
  await openEpisode(restricted)
  if (mounted) {
    const hd = {
      next: 2,
      fileId: 'c'.repeat(64),
      resolution: 1080,
      audio: ['en'],
    }
    await answer({
      ...uncertain,
      ...hd,
      sources: [1, 2],
      sourceDetails: [...uncertain.sourceDetails, hd],
    })
  }
  expect(Boolean(document.querySelector('video'))).toBe(mounted)
  fireEvent.click(await screen.findByRole('button', { name: /^Qualidade/u }))
  await choose(/4K/u)
  await waitFor(() => expect(requests).toHaveLength(2))
  await answer(uncertain)
  expect(document.querySelector('video')).toBeNull()
  expect(requests).toHaveLength(3)
  const request = JSON.parse(requests[2]!.body as string) as unknown
  expect(request).toMatchObject({
    acceptedAudio: ['original'],
    exactQuality: 2160,
    maxResolution: 2160,
    failedFiles: [],
  })
}

const track = {
  next: 1,
  fileId: SOURCE.fileId,
  resolution: 2160,
  audio: ['en'],
  audioEvidence: 'confirmed',
}
const verified = { ...uncertain, sourceDetails: [track] }

it.each([
  { reason: 'file', detail: { fileId: 'd'.repeat(64) } },
  { reason: 'language', detail: { audio: ['pt-BR'] } },
])(
  'rejects a direct 4K confirmation for another $reason',
  async ({ detail }) => {
    await openEpisode(false)
    fireEvent.click(await screen.findByRole('button', { name: /^Qualidade/u }))
    await choose(/4K/u)
    await waitFor(() => expect(requests).toHaveLength(2))
    await answer({
      ...verified,
      originalAudio: ['ja', 'en'],
      sources: [1, 2],
      sourceDetails: [
        { ...track, ...detail },
        { next: 2, fileId: 'c'.repeat(64), resolution: 720, audio: ['ja'] },
      ],
    })
    expect(document.querySelector('video')).toBeNull()
    await screen.findByRole('alert')
    expect(requests).toHaveLength(2)
  },
)

it.each([true, false])(
  'waits for the original track on the only 4K file (restricted: %s)',
  async (restricted) => {
    await inspectEpisode(restricted)
    await answer(verified)
    expect(document.querySelector('video')?.src).toBe(SOURCE.url)
    expect(requests).toHaveLength(3)
  },
)

it('replaces the mounted HD file only with verified 4K audio', async () => {
  await inspectEpisode(false, true)
  const url = 'https://link.example/other.mp4'
  const fileId = 'b'.repeat(64)
  await answer({
    ...verified,
    url,
    fileId,
    sourceDetails: [{ ...track, fileId }],
  })
  expect(document.querySelector('video')?.src).toBe(url)
})

it.each([
  { reason: 'unverified', source: uncertain.sourceDetails[0] },
  { reason: 'advertised', source: { audioEvidence: 'advertised' } },
  { reason: 'lower quality', source: { resolution: 1080 } },
  { reason: 'dub', source: { audio: ['pt-BR'] } },
  { reason: 'another file', source: { fileId: 'd'.repeat(64) } },
])('ends a 4K pick without looping on $reason', async ({ source }) => {
  await inspectEpisode(true)
  await answer({
    ...verified,
    sourceDetails: [{ ...track, ...source }],
  })
  await screen.findByRole('alert')
  expect(document.querySelector('video')).toBeNull()
  expect(requests).toHaveLength(3)
})

it('drops a late verification after leaving the episode', async () => {
  await inspectEpisode(false)
  const late = answer
  fireEvent.click(screen.getByRole('button', { name: 'Fechar o player' }))
  expect(requests[2]?.signal?.aborted).toBe(true)
  await late(verified)
  expect(document.querySelector('video')).toBeNull()
  expect(requests).toHaveLength(3)
})
