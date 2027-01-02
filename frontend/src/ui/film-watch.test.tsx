// @vitest-environment happy-dom
import { useCountdown, usePlayer } from '@filmes/finder/web-player'
import {
  act,
  renderHook,
  cleanup,
  fireEvent,
  render,
  screen,
} from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import {
  afterEach,
  beforeAll,
  expect,
  it,
  onTestFinished,
  vi,
  type Mock,
} from 'vite-plus/test'
import { receiveFailures } from '@filmes/finder/failure-report'
import { SubtitleCues } from './subtitle-cue'
import { appearanceOf } from '@filmes/finder/subtitle-appearance'
import { EpisodeMenu } from './finder-player-menu'
import { playerEpisodes } from '@filmes/finder/player-options'
import { FilmPlayer, AfterFilm } from './film-watch'
import { PLAYBACK_TERMS } from '#/content/terms'

// The page loads the player when it is first asked for: that load belongs to no
// test's wait.
beforeAll(() => import('./finder-player'))

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  localStorage.clear()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

/** The list the page asks for once it is open for 1 s (#3241), which a slow
 * run reaches: it is no play. */
const asksForList = (url: unknown, init?: { body?: unknown }) =>
  url === '/api/tv/resolver' &&
  (JSON.parse(init!.body as string) as { list?: boolean }).list === true

/** How many times a play asked the resolver for a source. */
const resolutions = (asked: Mock<typeof fetch>) =>
  asked.mock.calls.filter(
    ([url, init]) => url === '/api/tv/resolver' && !asksForList(url, init),
  ).length

it('names the failed episode and links to playback settings when no source matches', async () => {
  const resolve = vi.fn<typeof fetch>(async () =>
    Response.json({ error: 'no_source' }, { status: 404 }),
  )
  vi.stubGlobal('fetch', resolve)
  render(
    <FilmPlayer
      household="home"
      person="bruno"
      film="tt9050701"
      details={{ title: 'Vila Serena' }}
      episode={{ episodeId: 'tt9050713', season: 2, episode: 1, code: 'T2E1' }}
      position={0}
      profile={{
        preferredAudioLanguage: 'pt-BR',
        fallbackAudioLanguage: 'en',
        subtitleLanguage: 'pt-BR',
        subtitleFallbacks: [],
        autoplay: true,
        autoSkip: false,
        maxResolution: 720,
        subtitlesOnlyWhenAudioDiffers: true,
        subtitleSize: 'medium',
        subtitleStyle: 'white',
        subtitleAutosync: true,
        subtitleEdge: 'outline',
        subtitleBackground: 0,
        subtitleFont: 'sans',
        subtitlePosition: 'bottom',
      }}
    />,
  )
  expect((await screen.findByRole('alert')).textContent).toContain('T2E1')
  expect(
    screen
      .getByRole('link', { name: 'Você › Reprodução' })
      .getAttribute('href'),
  ).toBe('/reproducao')
  expect(resolutions(resolve)).toBe(1)
  await userEvent
    .setup()
    .click(screen.getByRole('button', { name: 'Tentar novamente' }))
  expect(resolutions(resolve)).toBe(2)
})

const notAired = {
  message: 'Este episódio ainda não estreou · Estreia em 27 nov',
  last: {
    episode: 'tt9050711',
    season: 1,
    number: 1,
    code: 'T1E1',
    title: 'Chegada',
    label: 'Assistir ao último que estreou · T1E1',
  },
}
/** Whether it tells of a playback start (#4326): `web-start.test.tsx`. */
const tellsStart = (init?: RequestInit) =>
  typeof init?.body === 'string' && 'start' in (JSON.parse(init.body) as object)
/** An Episódio nobody has a source for, whose search answers `answer`. */
async function searched(answer: () => Response | Promise<Response>) {
  const reports: object[] = []
  const stop = receiveFailures({
    leaves: async () => false,
    send: (failure) => void reports.push(failure),
  })
  onTestFinished(stop)
  const asked = vi.fn<typeof fetch>(async (url) =>
    url === '/api/tv/resolver'
      ? answer()
      : Response.json({ position: 0, revisions: [0] }),
  )
  vi.stubGlobal('fetch', asked)
  const advance = vi.fn<(id: string) => void>()
  render(
    <FilmPlayer
      {...film}
      film="tt9050701"
      advance={advance}
      episode={{ episodeId: 'tt9050712', season: 1, episode: 2, code: 'T1E2' }}
    />,
  )
  const { textContent } = await screen.findByRole('alert')
  const counted = asked.mock.calls.filter(
    ([url, init]) => url === '/api/tv/desfecho' && !tellsStart(init),
  )
  return { said: textContent, reports, advance, counted }
}

it('says that an Episódio has not aired and starts the last one that did, with no Relatório de falha (#4920)', async () => {
  const { said, reports, advance, counted } = await searched(() =>
    Response.json({ error: 'no_source', notAired }, { status: 404 }),
  )
  expect(said).toContain(notAired.message)
  expect(reports).toEqual([])
  expect(counted).toEqual([])
  expect(screen.getByRole('button', { name: 'Tentar novamente' })).toBeTruthy()
  await userEvent
    .setup()
    .click(screen.getByRole('button', { name: notAired.last.label }))
  expect(advance.mock.calls).toEqual([['tt9050711']])
})

it('keeps discovery under the private start without inventing playback evidence', async () => {
  const { reports } = await searched(() =>
    Response.json(
      { error: 'no_source' },
      {
        status: 404,
        headers: {
          'Finder-Discovery': JSON.stringify({
            mapped: 1,
            // Missing file names and unknown episode identities share this count.
            conflicts: 2,
            empty: 1,
            failed: 3,
            opened: 'https://private',
            dialogue: 'private'.repeat(80),
            providers: [
              {
                slot: 1,
                variant: 'mapped',
                evaluation: { wrongLanguage: 2, link: 'private' },
                raw: 513,
                omittedRows: 1,
                name: 'private',
              },
              { slot: 2, state: 'disabled', raw: -1 },
            ],
          }),
        },
      },
    ),
  )
  expect(reports[0]).toMatchObject({
    episodeId: 'tt9050712',
    playbackStart: {
      id: expect.stringMatching(/^[a-f0-9]{32}$/),
      movingAudio: 'unavailable',
      cues: 'unavailable',
      stall: 'unavailable',
    },
    steps: expect.arrayContaining([
      expect.objectContaining({
        discovery: {
          mapped: 1,
          conflicts: 2,
          empty: 1,
          failed: 3,
          providers: [
            { slot: 1, variant: 'mapped', raw: 513, omittedRows: 1 },
            { slot: 2, state: 'disabled' },
          ],
        },
      }),
    ]),
  })
  expect(JSON.stringify(reports)).not.toContain('private')
  const summary = screen.getByText('Detalhes da busca')
  expect(summary.closest('details')?.open).toBe(false)
  expect(summary.closest('details')?.textContent).toContain(
    'Episódio não confirmado',
  )
  expect(summary.closest('details')?.textContent).not.toContain(
    'Outro episódio',
  )
  expect(summary.closest('details')?.textContent).toContain(
    'Sem o áudio pedido',
  )
  expect(summary.closest('details')?.textContent).not.toContain('private')
})

it('keeps the words of a lost connection, whatever the calendar says', async () => {
  const { said, reports } = await searched(() => {
    throw new TypeError('offline')
  })
  expect(said).toContain('A conexão com o Finder caiu')
  expect(screen.queryByText('Detalhes da busca')).toBeNull()
  expect(reports).toHaveLength(1)
})

it('counts to the next episode only while the site does not say that it is still to air', async () => {
  vi.useFakeTimers()
  const next = { episode: 'tt9050714', season: 2, number: 2, code: 'T2E2' }
  const count = async (stillToAir?: string, answers = true) => {
    const ask = vi.fn<typeof fetch>(async () => {
      if (!answers) throw new TypeError('offline')
      return Response.json({ stillToAir })
    })
    vi.stubGlobal('fetch', ask)
    const advance = vi.fn<(id: string) => void>()
    const { unmount } = renderHook(() =>
      useCountdown({ ...next, title: '' }, true, { ...film, advance }),
    )
    await act(() => vi.advanceTimersByTimeAsync(10_000))
    unmount()
    expect(
      JSON.parse(ask.mock.calls[0]![1]!.body as string) as unknown,
    ).toMatchObject({ navigationOnly: true })
    return advance.mock.calls
  }
  expect(await count(next.episode)).toEqual([])
  expect(await count()).toEqual([[next.episode]])
  expect(await count(undefined, false)).toEqual([[next.episode]])
  vi.useRealTimers()
})

it('counts to a withheld episode once the site says that it airs today', async () => {
  const next = {
    episode: 'tt9050714',
    season: 2,
    number: 2,
    code: 'T2E2',
    title: 'O Farol',
    airDate: '2026-11-21',
    today: '2026-11-21',
  }
  const advance = vi.fn<(id: string) => void>()
  let atTheEnd: (signal?: AbortSignal | null) => Response | Promise<Response>
  const asked = vi.fn<() => void>()
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    if (url.endsWith('posicao'))
      return Response.json({ position: 0, revisions: [1] })
    const body = JSON.parse((init?.body as string) ?? '{}') as {
      list?: boolean
      navigationOnly?: boolean
    }
    if (body.navigationOnly) {
      asked()
      return atTheEnd(init?.signal)
    }
    return url.endsWith('resolver') && !body.list
      ? Response.json({
          url: 'https://link.example/episode.mp4',
          fileId: 'a'.repeat(64),
          next: 1,
          sources: [1],
          stillToAir: next.episode,
        })
      : Response.json({ subtitles: [], sources: [] })
  })
  const end = async () => {
    render(
      <FilmPlayer
        {...film}
        advance={advance}
        episode={{
          episodeId: 'tt9050713',
          season: 2,
          episode: 1,
          code: 'T2E1',
        }}
      />,
    )
    await act(() => vi.dynamicImportSettled())
    const video = await screen.findByLabelText<HTMLVideoElement>(/^Reprodução/)
    Object.defineProperty(video, 'readyState', { value: 4 })
    await act(async () => fireEvent.loadedMetadata(video))
    expect(asked).not.toHaveBeenCalled()
    vi.useFakeTimers()
    await act(async () => fireEvent.ended(video))
  }
  const over = () => {
    cleanup()
    vi.useRealTimers()
    asked.mockClear()
  }

  atTheEnd = () => Response.json({ nextEpisode: next })
  await end()
  await act(() => vi.advanceTimersByTimeAsync(0))
  expect(screen.getByText(/Próximo episódio em 10 s/)).not.toBeNull()
  await act(() => vi.advanceTimersByTimeAsync(10_000))
  expect(advance.mock.calls).toEqual([[next.episode]])
  over()

  atTheEnd = () => Response.json({ stillToAir: next.episode })
  await end()
  await act(() => vi.advanceTimersByTimeAsync(20_000))
  expect(asked).toHaveBeenCalledOnce()
  expect(screen.queryByText(/Próximo episódio/)).toBeNull()
  over()

  const failures = vi.fn<(failure: { code?: string }) => void>()
  const stop = receiveFailures({ leaves: async () => true, send: failures })
  atTheEnd = () => Response.json({}, { status: 500 })
  await end()
  await act(() => vi.advanceTimersByTimeAsync(20_000))
  expect(screen.queryByText(/Próximo episódio/)).toBeNull()
  over()
  atTheEnd = (signal) =>
    new Promise((resolve, reject) => {
      signal!.addEventListener('abort', () => reject(signal!.reason as Error))
      setTimeout(() => resolve(Response.json({ nextEpisode: next })), 9000)
    })
  await end()
  await act(() => vi.advanceTimersByTimeAsync(20_000))
  expect(screen.queryByText(/Próximo episódio/)).toBeNull()
  expect(failures.mock.calls.map(([{ code }]) => code)).toEqual([
    'gateway_error',
    'network_timeout',
  ])
  stop()
  expect(advance).toHaveBeenCalledOnce()
})

it('asks at the credits and again at the end, for a day that turns between them', async () => {
  const next = { episode: 'tt9050714', code: 'T2E2', title: 'O Farol' }
  const answers = [{ stillToAir: next.episode }, { nextEpisode: next }]
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    const body = JSON.parse((init?.body as string) ?? '{}') as {
      list?: boolean
      navigationOnly?: boolean
    }
    if (body.navigationOnly) return Response.json(answers.shift())
    if (url.endsWith('posicao'))
      return Response.json({ position: 0, revisions: [1] })
    return url.endsWith('resolver') && !body.list
      ? Response.json({
          url: 'https://link.example/episode.mp4',
          fileId: 'a'.repeat(64),
          next: 1,
          sources: [1],
          stillToAir: next.episode,
          markers: { credits: { start: 50, end: 60 } },
        })
      : Response.json({ subtitles: [], sources: [] })
  })
  render(
    <FilmPlayer
      {...film}
      advance={vi.fn<(id: string) => void>()}
      episode={{ episodeId: 'tt9050713', season: 2, episode: 1, code: 'T2E1' }}
    />,
  )
  const video = await screen.findByLabelText<HTMLVideoElement>(/^Reprodução/)
  Object.defineProperty(video, 'readyState', { value: 4 })
  await act(async () => fireEvent.loadedMetadata(video))
  for (const [seconds, left] of [
    [40, 2],
    [51, 1],
    [52, 1],
  ] as const) {
    video.currentTime = seconds
    await act(async () => fireEvent.timeUpdate(video))
    expect(answers).toHaveLength(left)
  }
  expect(screen.queryByText(/Próximo episódio/)).toBeNull()
  await act(async () => fireEvent.ended(video))
  expect(answers).toHaveLength(0)
  expect(await screen.findByText(/Próximo episódio em/)).not.toBeNull()
})

it('offers the chosen film without submitting and lets the viewer dismiss it', async () => {
  const send = vi.fn<typeof fetch>()
  vi.stubGlobal('fetch', send)
  const user = userEvent.setup()
  render(
    <AfterFilm
      {...film}
      details={{ ...film.details, secondTitle: 'The Irishman' }}
      responseSession="evening"
    />,
  )
  expect(screen.getByText('O Irlandês · The Irishman')).toBeTruthy()
  const link = screen.getByRole('link', { name: 'Contar como foi' })
  expect(link.getAttribute('href')).toBe('/sessoes/evening/contar')
  await user.click(screen.getByRole('button', { name: 'Agora não' }))
  expect(screen.queryByRole('link', { name: 'Contar como foi' })).toBeNull()
  expect(send).not.toHaveBeenCalled()
})

const film = {
  household: 'home',
  person: 'bruno',
  film: 'tt9000101',
  details: { title: 'O Irlandês' },
  position: 0,
  profile: {
    preferredAudioLanguage: 'pt-BR',
    fallbackAudioLanguage: 'en',
    subtitleLanguage: 'pt-BR',
    subtitleFallbacks: [],
    autoplay: true,
    autoSkip: false,
    maxResolution: 720,
    subtitlesOnlyWhenAudioDiffers: true,
    subtitleSize: 'medium',
    subtitleStyle: 'white',
    subtitleAutosync: true,
    subtitleEdge: 'outline',
    subtitleBackground: 0,
    subtitleFont: 'sans',
    subtitlePosition: 'bottom',
  },
} as const

it.each(['cancel', 'keep'])(
  'focuses automatic quality and keeps the height on %s',
  async (choice) => {
    const key =
      'finder:quality:' +
      JSON.stringify([film.household, film.person, film.film])
    localStorage.setItem(key, '720')
    const resolve = vi.fn<typeof fetch>(async () =>
      Response.json({ error: 'no_source' }, { status: 404 }),
    )
    vi.stubGlobal('fetch', resolve)
    render(<FilmPlayer {...film} />)
    await userEvent
      .setup()
      .click(screen.getByRole('button', { name: 'Assistir filme' }))
    const action = await screen.findByRole('button', {
      name: 'Usar qualidade automática',
    })
    expect(document.activeElement).toBe(action)
    if (choice === 'cancel')
      fireEvent(action.closest('dialog')!, new Event('cancel'))
    else
      await userEvent
        .setup()
        .click(screen.getByRole('button', { name: 'Manter 720p' }))
    expect(
      screen.queryByRole('button', { name: 'Usar qualidade automática' }),
    ).toBeNull()
    expect(localStorage.getItem(key)).toBe('720')
    expect(resolutions(resolve)).toBe(1)
  },
)

it('offers restart only for a saved film and keeps its place on failure', async () => {
  const resolve = vi.fn<typeof fetch>(async () =>
    Response.json({ error: 'provider_denied' }, { status: 502 }),
  )
  vi.stubGlobal('fetch', resolve)
  const page = render(<FilmPlayer {...film} />)
  const restart = () =>
    screen.queryByRole('button', { name: 'Começar do início' })
  expect(restart()).toBeNull()
  page.rerender(<FilmPlayer key="saved" {...film} position={620000} />)
  await userEvent.setup().click(restart()!)
  await screen.findByRole('alert')
  expect(resolutions(resolve)).toBe(1)
  await userEvent
    .setup()
    .click(screen.getByRole('button', { name: 'Fechar o player' }))
  expect(screen.getByText('Continuar de 10:20')).toBeTruthy()
})

it('offers a fresh search after episode restrictions without retrying refused files', async () => {
  const calls: { blocked: string[]; refresh?: boolean }[] = []
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    if (!url.endsWith('resolver')) return Response.json({ position: 0 })
    if (typeof init.body !== 'string')
      throw new Error('Expected a resolver body')
    const body = JSON.parse(init.body) as (typeof calls)[number]
    calls.push(body)
    if (body.refresh) return Response.json({ sources: [], sourceDetails: [] })
    const next = calls.length
    return Response.json(
      {
        advance: {
          next,
          fileId: 'file' + next,
          remaining: 2 - next,
          reason: 'file_restricted',
        },
      },
      { status: 202 },
    )
  })
  render(
    <FilmPlayer
      {...film}
      episode={{ episodeId: 'tt9050713', season: 1, episode: 2, code: 'T1E2' }}
    />,
  )
  const alert = await screen.findByRole('alert')
  expect(alert.textContent).toContain('T1E2')
  expect(calls.map((c) => c.blocked)).toEqual([[], ['file1']])
  await userEvent
    .setup()
    .click(screen.getByRole('button', { name: 'Buscar novas fontes' }))
  expect(calls).toHaveLength(3)
  expect(calls[2]).toMatchObject({ refresh: true, blocked: ['file1', 'file2'] })
  expect((await screen.findByRole('alert')).textContent).toContain(
    'Nenhuma fonte nova',
  )
})

it.each([
  ['provider_unavailable', 502, 1],
  ['provider_denied', 502, 1],
  ['gateway_error', 502, 2],
  ['network_timeout', 0, 2],
] as const)(
  'waits for a deliberate retry after %s',
  async (reason, status, calls) => {
    const resolve = vi.fn<typeof fetch>(async () => {
      if (!status) throw new DOMException('Timeout', 'TimeoutError')
      if (reason === 'gateway_error')
        return new Response('{"error":{}}', { status })
      if (reason === 'provider_unavailable')
        return new Response('<html>', {
          status,
          headers: { 'X-Finder-Error': reason },
        })
      return Response.json({ error: reason }, { status })
    })
    vi.stubGlobal('fetch', resolve)
    render(<FilmPlayer {...film} />)
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Assistir filme' }))
    await screen.findByRole('alert')
    expect(resolutions(resolve)).toBe(calls)
    expect(document.body.textContent).not.toMatch(new RegExp(`${reason}|HTTP`))
    await user.click(screen.getByRole('button', { name: 'Tentar novamente' }))
    expect(resolutions(resolve)).toBe(calls * 2)
  },
)

it.each([
  [
    'a throttled addon',
    async () => Response.json({ error: 'addon_throttled' }, { status: 502 }),
    'As fontes de torrent pediram uma pausa por excesso de pedidos. Tente de novo em um minuto.',
  ],
  [
    'a gateway page',
    async () => new Response('<html>Bad Gateway</html>', { status: 504 }),
    'O serviço do Finder falhou ao buscar a fonte. Espere um minuto e tente novamente.',
  ],
  [
    'a request that never reached the server',
    async (): Promise<Response> => {
      throw new TypeError('Failed to fetch')
    },
    'A conexão com o Finder caiu. Tente novamente.',
  ],
  [
    'a request that outlasted its timeout',
    async (): Promise<Response> => {
      throw new DOMException('The operation timed out.', 'TimeoutError')
    },
    'O Finder demorou demais para responder. Confira a conexão e tente novamente.',
  ],
  [
    'a Casa without playback',
    async () => Response.json({ error: 'playback_off' }, { status: 403 }),
    'A reprodução não está liberada nesta Casa. Peça a quem cuida do Finder para liberar.',
  ],
  [
    'a refusal with no body',
    async () => new Response(null, { status: 403 }),
    'O Finder não liberou esta reprodução. Atualize o app ou a página e tente novamente.',
  ],
])(
  'says the cause in words, never its code, for %s',
  async (_, answer, message) => {
    vi.stubGlobal('fetch', vi.fn<() => Promise<Response>>(answer))
    render(<FilmPlayer {...film} />)
    await userEvent
      .setup()
      .click(screen.getByRole('button', { name: 'Assistir filme' }))
    expect((await screen.findByRole('alert')).textContent).toBe(message)
    expect(document.body.textContent).not.toMatch(/HTTP|[a-z]_[a-z]/)
  },
)

it('gives the resolver request a timeout', async () => {
  const resolve = vi.fn<(url: string, init: RequestInit) => Promise<Response>>(
    async () => Response.json({ error: 'busy' }, { status: 429 }),
  )
  vi.stubGlobal('fetch', resolve)
  render(<FilmPlayer {...film} />)
  await userEvent
    .setup()
    .click(screen.getByRole('button', { name: 'Assistir filme' }))
  await screen.findByRole('alert')
  const [, init] = resolve.mock.calls.find(([url]) => url.endsWith('resolver'))!
  expect(init.signal).toBeInstanceOf(AbortSignal)
})

it.each([
  ['unauthorized', 401, 'Entrar de novo', '/entrar?voltar=%2F'],
  ['invalid_key', 502, 'Abrir a Casa', '/casas/home'],
  ['provider_denied', 502, 'Abrir a Casa', '/casas/home'],
])(
  'offers the next step of %s as a link',
  async (error, status, name, href) => {
    vi.stubGlobal(
      'fetch',
      vi.fn<() => Promise<Response>>(async () =>
        Response.json({ error }, { status }),
      ),
    )
    render(<FilmPlayer {...film} />)
    await userEvent
      .setup()
      .click(screen.getByRole('button', { name: 'Assistir filme' }))
    await screen.findByRole('alert')
    expect(screen.getByRole('link', { name }).getAttribute('href')).toBe(href)
  },
)

it.each([true, false])(
  'traces a gateway reply after media failure=%s without retaining private details',
  async (replacement) => {
    let first = replacement
    vi.stubGlobal('fetch', async (url: string) => {
      if (!url.endsWith('resolver')) return Response.json({ position: 0 })
      if (first) {
        first = false
        return Response.json({
          url: 'https://private.test/video',
          next: 1,
          sources: [1, 2],
        })
      }
      return new Response('<html>private</html>', {
        status: 502,
        headers: { 'Finder-Resolver': 'private' },
      })
    })
    const { result } = renderHook(() => usePlayer(film, () => {}))
    await act(() => result.current.play(0))
    if (replacement) await act(() => result.current.play(1, true))
    const trace = result.current.diagnostics()
    expect(trace.map((e) => e.operation)).toEqual(
      replacement
        ? ['start', 'media', 'replacement', 'retry']
        : ['start', 'retry'],
    )
    expect(trace.at(-1)).toMatchObject({
      status: 502,
      reason: 'server',
      format: 'unreadable',
      duration: expect.any(Number),
    })
    expect(JSON.stringify(trace)).not.toMatch(
      /private|bruno|tt9000101|home|https/,
    )
  },
)

it('keeps only recent, bounded categories from a structured 502', async () => {
  const clock = vi.spyOn(performance, 'now').mockReturnValue(100)
  try {
    vi.stubGlobal('fetch', async () =>
      Response.json(
        { error: 'provider_unavailable', detail: 'private' },
        { status: 502, headers: { 'Finder-Resolver': 'add/rejected' } },
      ),
    )
    const { result } = renderHook(() => usePlayer(film, () => {}))
    for (let i = 0; i < 17; i++) await act(() => result.current.play(0))
    const trace = result.current.diagnostics()
    expect(trace).toHaveLength(16)
    expect(trace.at(-1)).toMatchObject({
      status: 502,
      reason: 'provider',
      format: 'json',
      origin: 'add/rejected',
    })
    expect(JSON.stringify(trace)).not.toContain('private')
    clock.mockReturnValue(300100)
    expect(result.current.diagnostics()).toEqual([])
  } finally {
    clock.mockRestore()
  }
})

it('preserves the unreadable format when a header identifies the provider failure', async () => {
  vi.stubGlobal(
    'fetch',
    async () =>
      new Response('<html>private</html>', {
        status: 502,
        headers: {
          'Finder-Resolver': 'add/rejected',
          'X-Finder-Error': 'provider_unavailable',
        },
      }),
  )
  const { result } = renderHook(() => usePlayer(film, () => {}))
  await act(() => result.current.play(0))
  expect(result.current.diagnostics()).toEqual([
    expect.objectContaining({
      reason: 'provider',
      format: 'unreadable',
      origin: 'add/rejected',
    }),
  ])
})

it.each([true, false])(
  'returns control at the file boundary (exhausted=%s)',
  async (exhausted) => {
    const calls: number[] = []
    vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
      if (!url.endsWith('resolver')) return Response.json({ position: 13 })
      if (typeof init.body !== 'string')
        throw new Error('Expected a resolver body')
      const { from } = JSON.parse(init.body) as { from: number }
      calls.push(from)
      return Response.json({
        url: 'https://fixture.test/' + from,
        next: from + 1,
        sources: exhausted ? [1] : [1, 2, 3],
        manualFallback: true,
      })
    })
    const { result } = renderHook(() => usePlayer(film, () => {}))
    await act(() => result.current.play(0))
    await act(() => result.current.play(1, true))
    if (!exhausted) {
      await act(() => result.current.play(2, true))
      await act(() => result.current.play(3, true))
    }
    const expected = exhausted ? [0] : [0, 1, 2]
    expect(calls).toEqual(expected)
    expect(result.current.failure?.links?.[0].label).toBe('Abrir no VLC')
    expect(result.current.failure?.resume?.position).toBe(13)
    expect(result.current.failure?.message).toContain('fonte')
    await act(() => result.current.chooseSource(1))
    await act(() => result.current.play(1, true))
    expect(calls).toEqual([...expected, 0])
  },
)

it('keeps a local torrent inside the Finder', async () => {
  vi.stubGlobal('fetch', async (url: string) =>
    url.endsWith('resolver')
      ? Response.json({
          url: 'http://127.0.0.1:11471/movie',
          local: true,
          next: 1,
          sources: [1],
          skipped: 1,
        })
      : Response.json({ position: 13 }),
  )
  const { result } = renderHook(() => usePlayer(film, () => {}))
  await act(() => result.current.play(0))
  await act(() => result.current.play(1, true))
  expect(result.current.failure?.message).toContain('fonte')
  expect(result.current.failure?.links).toBeUndefined()
})

it('excludes only links that failed and keeps a manual switch deliberate', async () => {
  const history: string[][] = []
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    if (!url.endsWith('resolver')) return Response.json({ position: 13 })
    if (typeof init.body !== 'string')
      throw new Error('Expected a resolver body')
    const { links, from } = JSON.parse(init.body) as {
      links: string[]
      from: number
    }
    history.push(links)
    return Response.json({
      url: 'https://fixture.test/' + from,
      next: from + 1,
      sources: [1, 2, 3],
      linkId: 'opaque' + from,
      manualFallback: true,
    })
  })
  const { result } = renderHook(() => usePlayer(film, () => {}))
  await act(() => result.current.play(0))
  await act(() => result.current.play(1, true))
  await act(() => result.current.play(0))
  await act(async () => {
    void result.current.chooseSource(2)
  })
  expect(result.current.source?.next).toBe(1)
  await act(async () => result.current.replacement?.check())
  expect(result.current.source?.next).toBe(1)
  expect(result.current.failure?.message).toBe(
    'Fonte 2 não abriu. Continua na Fonte 1.',
  )
  await act(async () => {
    void result.current.chooseSource(2)
  })
  await act(async () =>
    result.current.replacement?.check(document.createElement('video')),
  )
  await act(() => result.current.play(2, true))
  expect(history).toEqual([[], ['opaque0'], ['opaque0'], [], []])
  expect(result.current.failure?.links?.[0].label).toBe('Abrir no VLC')
})

it('keeps malformed response excerpts out of diagnostics and warnings', async () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
  try {
    vi.stubGlobal('fetch', async () => new Response('private-body'))
    const { result } = renderHook(() => usePlayer(film, () => {}))
    await act(() => result.current.play(0))
    expect(result.current.diagnostics()).toMatchObject([
      { reason: 'malformed' },
    ])
    expect(warn.mock.calls.flat().map(String).join(' ')).not.toContain(
      'private-body',
    )
  } finally {
    warn.mockRestore()
  }
})

it('keeps file failures from parallel reads through an outage and an explicit retry', async () => {
  const history: string[][] = []
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    if (!url.endsWith('resolver')) return Response.json({ position: 13 })
    if (typeof init.body !== 'string')
      throw new Error('Expected a resolver body')
    const body = JSON.parse(init.body) as { failedFiles: string[] }
    history.push(body.failedFiles)
    if (history.length === 1)
      return Response.json({
        advance: { next: 1, fileId: 'bad', remaining: 3, reason: 'no_source' },
      })
    if (history.length === 2)
      return Response.json(
        { error: 'provider_unavailable', failures: { dead: 'no_source' } },
        { status: 502 },
      )
    return Response.json({
      url: 'https://fixture.test/3',
      next: 3,
      sources: [3, 4],
    })
  })
  const { result } = renderHook(() => usePlayer(film, () => {}))
  await act(() => result.current.play(0))
  expect(history).toHaveLength(2)
  await act(() => result.current.play(0))
  expect(history[2]).toEqual(['bad', 'dead'])
})

it('confirms the named phone, viewer and title before requesting a download', async () => {
  const user = userEvent.setup()
  const preview = {
    name: 'Bruno',
    phones: [{ id: 'abc', name: 'Pixel · ABC' }],
    items: [{ id: film.film, title: film.details.title, reports: [] }],
  }
  const request = vi
    .fn<(url: string, options: { body: string }) => Promise<Response>>()
    .mockResolvedValueOnce(Response.json({ ...preview, phones: [] }))
    .mockResolvedValueOnce(Response.json(preview))
    .mockRejectedValueOnce(new Error('lost reply'))
    .mockResolvedValueOnce(
      Response.json({
        ...preview,
        items: [
          {
            ...preview.items[0],
            reports: [{ device: 'abc', status: 'requested' }],
          },
        ],
      }),
    )
  vi.stubGlobal('fetch', async (url: string, options: { body: string }) =>
    asksForList(url, options) ? Response.json({}) : request(url, options),
  )
  render(<FilmPlayer {...film} extras={document.body} />)
  await user.click(screen.getByText('Baixar no celular'))
  await user.click(await screen.findByText('Atualizar pedidos'))
  expect(screen.getByText('Download para Bruno')).toBeTruthy()
  expect(screen.getByText(film.details.title)).toBeTruthy()
  await user.click(screen.getByText('Enviar para Pixel · ABC'))
  await user.click(await screen.findByText('Consultar pedidos'))
  expect(await screen.findByText(/Pedido enviado/)).toBeTruthy()
  expect(screen.queryByText(/Disponível offline/)).toBeNull()
  expect(
    request.mock.calls.filter(
      ([, options]) =>
        (JSON.parse(options.body) as { destination?: string }).destination ===
        'abc',
    ),
  ).toHaveLength(1)
})

it.each(['restricted', 'missing', 'unreadable'])(
  'keeps searching after a %s first file, ambiguous audio and a missing German track',
  async (first) => {
    const sourceDetails = ['en', 'de', 'de', 'de', 'de', 'deu'].map(
      (tag, i) => ({
        next: i + 1,
        fileId: String(i + 1),
        audio: [tag],
        ambiguousAudio: i === 3,
      }),
    )
    vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
      if (!url.endsWith('resolver')) return Response.json({ position: 13 })
      if (typeof init.body !== 'string')
        throw new Error('Expected a resolver body')
      const { from } = JSON.parse(init.body) as { from: number }
      if (from === 1 && first === 'missing')
        return Response.json({ error: 'no_source' }, { status: 404 })
      if (from === 1 && first === 'restricted')
        return Response.json({ error: 'file_restricted' }, { status: 451 })
      return Response.json({
        url: 'https://fixture.test/' + from,
        next: from + 1,
        fileId: String(from + 1),
        sources: [1, 2, 3, 4, 5, 6],
        sourceDetails,
      })
    })
    const { result } = renderHook(() => usePlayer(film, () => {}))
    await act(() => result.current.play(0))
    await act(async () => {
      void result.current.chooseSource(2, 'de')
    })
    if (first === 'unreadable')
      await act(async () => result.current.replacement?.check())
    for (const next of [3, 4, 5, 6]) {
      expect(result.current.source?.next).toBe(1)
      expect(result.current.replacement?.source.next).toBe(next)
      expect(result.current.audioResults[next]).toBe('pending')
      expect(result.current.recovering).toBe(
        `Procurando em 5 fontes em alemão ao mesmo tempo · ${next - 2} ${next === 3 ? 'descartada' : 'descartadas'}`,
      )
      const video = document.createElement('video')
      if (next === 5)
        Object.defineProperty(video, 'audioTracks', {
          value: [{ language: 'en' }],
        })
      await act(async () =>
        result.current.replacement?.check(next === 3 ? undefined : video),
      )
    }
    expect(result.current.source?.next).toBe(6)
    expect(result.current.audioResults).toEqual({
      2: first === 'unreadable' ? 'incompatible' : first,
      3: 'incompatible',
      4: 'unconfirmed',
      5: 'unconfirmed',
      6: 'playable',
    })
  },
)

it.each(['provider_denied', 'provider_unavailable', 'addon_throttled'])(
  'stops the language search on %s and keeps the original file',
  async (error) => {
    const attempts: number[] = []
    vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
      if (!url.endsWith('resolver')) return Response.json({ position: 13 })
      if (typeof init.body !== 'string')
        throw new Error('Expected a resolver body')
      const { from } = JSON.parse(init.body) as { from: number }
      if (from) {
        attempts.push(from + 1)
        return Response.json({ error }, { status: 502 })
      }
      return Response.json({
        url: 'https://fixture.test/original',
        next: 1,
        sources: [1, 2, 3],
        sourceDetails: [
          { next: 2, audio: ['de'] },
          { next: 3, audio: ['de'] },
        ],
      })
    })
    const { result } = renderHook(() => usePlayer(film, () => {}))
    await act(() => result.current.play(0))
    await act(() => result.current.chooseSource(2, 'de'))
    expect(attempts).toEqual([2])
    expect(result.current.source?.next).toBe(1)
    expect(result.current.failure?.code).toBe(error)
  },
)

it('ignores late media events after cancellation and a newer source choice', async () => {
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    if (!url.endsWith('resolver')) return Response.json({ position: 13 })
    if (typeof init.body !== 'string')
      throw new Error('Expected a resolver body')
    const { from } = JSON.parse(init.body) as { from: number }
    return Response.json({
      url: 'https://fixture.test/' + from,
      next: from + 1,
      sources: [1, 2, 3],
      audio: ['de'],
    })
  })
  const { result } = renderHook(() => usePlayer(film, () => {}))
  await act(() => result.current.play(0))
  const choose = async (next: number) => {
    await act(async () => {
      void result.current.chooseSource(next, 'de')
    })
    expect(result.current.replacement?.source.next).toBe(next)
    return result.current.replacement!
  }
  const cancelled = await choose(2)
  await act(async () => result.current.stopRecovery(false))
  await act(async () => cancelled.check(document.createElement('video')))
  expect(result.current.pending).toBe(false)
  expect(result.current.source?.next).toBe(1)
  const superseded = await choose(2)
  const latest = await choose(3)
  await act(async () => superseded.check(document.createElement('video')))
  expect(result.current.source?.next).toBe(1)
  expect(result.current.replacement?.source.next).toBe(3)
  await act(async () => latest.check(document.createElement('video')))
  expect(result.current.source?.next).toBe(3)
})

it('browses seasons without advancing and only plays an available pick', async () => {
  const user = userEvent.setup()
  const advance = vi.fn<(id: string) => void>()
  const close = vi.fn<() => void>()
  const source = playerEpisodes(
    [
      { episode: 'one', season: 1, number: 1, code: 'T1E1', title: 'Início' },
      { episode: 'two', season: 1, number: 2, code: 'T1E2', title: 'Verão' },
      {
        episode: 'three',
        season: 2,
        number: 1,
        code: 'T2E1',
        title: 'Inverno',
      },
    ],
    2,
    1,
    (_, n) => n === 2,
  )
  render(<EpisodeMenu source={source} advance={advance} onClose={close} />)
  expect(document.activeElement?.textContent).toContain('T2E1')
  const selector = screen.getByRole('combobox', { name: 'Temporada' })
  await user.selectOptions(selector, '1')
  expect(screen.queryByText(/T2E1/)).toBeNull()
  await user.click(screen.getByRole('button', { name: /T1E1.*Indisponível/ }))
  await user.selectOptions(selector, '2')
  expect(screen.getByRole('button', { current: true }).textContent).toContain(
    'T2E1',
  )
  await user.keyboard('{Escape}')
  expect(close).toHaveBeenCalledOnce()
  expect(advance).not.toHaveBeenCalled()
  await user.selectOptions(selector, '1')
  await user.click(screen.getByRole('button', { name: /T1E2/ }))
  expect(advance).toHaveBeenCalledWith('two')
})

/** Four files, three in German, behind a resolver that answers one at a time. */
function germanFiles(
  answer: (
    from: number,
    failed: readonly unknown[],
  ) => object | Promise<object>,
) {
  const asked: Record<string, unknown>[] = []
  vi.stubGlobal('fetch', async (path: string, init: RequestInit) => {
    if (!path.endsWith('resolver'))
      return Response.json({ position: 0, revisions: [0] })
    if (typeof init.body !== 'string')
      throw new Error('Expected a resolver body')
    const body = JSON.parse(init.body) as Record<string, unknown>
    asked.push(body)
    const found = body.refresh
      ? {}
      : await answer(Number(body.from), [body.failedFiles].flat())
    if ('error' in found) return Response.json(found, { status: 404 })
    const tags = ['de', 'de', 'de', 'en']
    return Response.json({
      sources: [1, 2, 3, 4],
      originalAudio: ['de'],
      sourceDetails: tags.map((tag, i) => ({
        next: i + 1,
        fileId: String(i + 1),
        audio: [tag],
      })),
      ...found,
    })
  })
  return asked
}
const opened = (n: number, audio: string) => ({
  url: 'https://fixture.test/' + n,
  next: n,
  fileId: String(n),
  audio: [audio],
})
const stepped = (n: number) => ({
  advance: {
    next: n,
    fileId: String(n),
    reason: 'no_source',
    remaining: 4 - n,
  },
})
const originalProfile = { ...film.profile, preferredAudioLanguage: 'original' }

it('tries every file in the original language before another plays, and says so (#2703)', async () => {
  const asked = germanFiles((from, failed) =>
    from === 0
      ? opened(1, 'de')
      : failed.includes('3')
        ? opened(4, 'en')
        : { error: 'no_source' },
  )
  const { result } = renderHook(() =>
    usePlayer({ ...film, profile: originalProfile }, () => {}),
  )
  await act(() => result.current.play(0))
  expect(result.current.source?.missed).toBeUndefined()
  await act(() => result.current.play(1, true))
  // The two German files left, before any request that may bring another.
  expect(asked.slice(1, 3).map((body) => body.expectedFile)).toEqual(['2', '3'])
  expect(result.current.source?.fileId).toBe('4')
  expect(result.current.source?.missed).toBe(
    'Nenhuma fonte abriu em alemão. Tocando em inglês.',
  )
})

/** An English file plays for want of a German one, and the list then has one. */
async function fellBack(connection?: string, slow = false) {
  const connected = Object.assign(new EventTarget(), { type: connection })
  vi.stubGlobal(
    'navigator',
    Object.assign(navigator, { connection: connected }),
  )
  const asked: Record<string, unknown>[] = []
  const ids = ['e'.repeat(64), 'd'.repeat(64)]
  const files = ['en', 'de'].map((tag, i) => ({
    next: i + 1,
    fileId: ids[i],
    audio: [tag],
  }))
  vi.stubGlobal('fetch', async (path: string, init: RequestInit) => {
    if (!path.endsWith('resolver'))
      return Response.json({ position: 0, revisions: [0] })
    if (typeof init.body !== 'string')
      throw new Error('Expected a resolver body')
    const body = JSON.parse(init.body) as Record<string, unknown>
    asked.push(body)
    // The German file ranks first now: the English one moves.
    const listed = [files[1], files[0]].map((d, i) => ({ ...d, next: i + 1 }))
    if (body.refresh) {
      return Response.json({ sources: [1, 2], sourceDetails: listed })
    }
    const file = body.expectedFile ? files[1] : files[0]
    return Response.json({
      ...file,
      next: 1,
      url: 'https://fixture.test/' + file.audio[0],
      sources: [1],
      sourceDetails: body.expectedFile ? listed : [files[0]],
      originalAudio: ['de'],
      // The server was slow to open it, and gave the English one.
      ...(slow && { failures: { [ids[1]!]: 'file_stalled' } }),
    })
  })
  const hook = renderHook(() =>
    usePlayer(
      { ...film, film: 'tt9000106', profile: originalProfile },
      () => {},
    ),
  )
  const player = () => hook.result.current
  await act(() => player().play(0))
  await act(async () => player().recovered())
  return { asked, connected, ids, player }
}

const WINDOWS = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/142.0.0.0'

/** The two German files step aside for `reason`, and the English one plays. */
async function steppedAside(agent: string, reason: string) {
  vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(agent)
  germanFiles((_, failed) => {
    const next = [1, 2, 3].find((n) => !failed.includes(String(n)))
    if (!next) return opened(4, 'en')
    const { advance } = stepped(next)
    return { advance: { ...advance, reason } }
  })
  const { result } = renderHook(() =>
    usePlayer({ ...film, profile: originalProfile }, () => {}),
  )
  await act(() => result.current.play(0))
  expect(result.current.source?.fileId).toBe('4')
  return result
}

it('while another language plays, offers hers in the app on a phone, also once its line left or was closed (#2765, #3186)', async () => {
  localStorage.setItem('finder.continuar.tt9000101', '{"handoff":"old"}')
  const result = await steppedAside(ANDROID, 'no_source')
  // Kept once for a card that is gone.
  expect(localStorage.getItem('finder.continuar.tt9000101')).toBeNull()
  expect(result.current.languageElsewhere?.language).toBe('de')
  act(() => result.current.languageLine.leave('app de'))
  expect(result.current.languageLine).toMatchObject({ left: 'app de' })
  act(() => result.current.languageLine.close())
  expect(result.current.languageLine).toMatchObject({ closed: true })
  expect(result.current.preferredInApp?.language).toBe('de')
  expect(result.current.inApp?.href).toMatch(/^intent:/)
})

it('keeps the question about her language for Voz after its time (#3186)', async () => {
  vi.useFakeTimers()
  try {
    const { asked, player } = await fellBack()
    await act(() => vi.advanceTimersByTimeAsync(60_000))
    expect(player().languageOffer?.status).toBe('ask')
    await act(async () => player().languageOffer?.accept())
    expect(asked.length).toBeGreaterThan(1)
    expect(player().languageOffer?.status).toBe('ready')
  } finally {
    vi.useRealTimers()
  }
})

it('offers the Motor for her language on a computer without it (#2765)', async () => {
  const result = await steppedAside(WINDOWS, 'no_source')
  expect(result.current.preferredInApp).toBeUndefined()
  expect(result.current.languageElsewhere).toMatchObject({
    language: 'de',
    motor: expect.stringMatching(/\.msi$/) as string,
  })
})

it('offers nothing for files Real-Debrid blocked (#2765)', async () => {
  const result = await steppedAside(ANDROID, 'file_restricted')
  expect(result.current.languageElsewhere).toBeUndefined()
  expect(result.current.preferredInApp).toBeUndefined()
})

it('looks for her language once when she asks, and switches only when she accepts (#2704)', async () => {
  const { asked, ids, player } = await fellBack()
  expect(player().languageOffer).toMatchObject({
    language: 'de',
    status: 'ask',
  })
  expect(asked).toHaveLength(1)
  await act(async () => player().languageOffer?.accept())
  expect(asked.slice(1)).toMatchObject([
    { refresh: true, requestedAudio: 'de' },
    { expectedFile: ids[1], manual: true, from: 0 },
  ])
  expect(player().languageOffer?.status).toBe('ready')
  expect(player().source).toMatchObject({ fileId: ids[0], next: 2 })
  await act(async () => player().languageOffer?.accept())
  // What plays stays until the German file shows its picture.
  expect(player().source?.fileId).toBe(ids[0])
  await act(async () =>
    player().replacement?.check(document.createElement('video')),
  )
  expect(player().source?.fileId).toBe(ids[1])
  expect(player().languageOffer).toBeUndefined()
})

it('does not ask again for a file it set aside while it looks for her language', async () => {
  const { asked, player } = await fellBack(undefined, true)
  await act(async () => player().languageOffer?.accept())
  expect(asked.slice(1)).toMatchObject([
    { refresh: true, requestedAudio: 'de' },
  ])
  expect(player().languageOffer?.status).not.toBe('ready')
})

it('looks for her language by itself on Wi-Fi, until she says no (#2704)', async () => {
  vi.useFakeTimers()
  try {
    const { asked, player } = await fellBack('wifi')
    expect(player().languageOffer).toBeUndefined()
    await act(() => vi.advanceTimersByTimeAsync(59_000))
    expect(asked).toHaveLength(1)
    await act(() => vi.advanceTimersByTimeAsync(1_000))
    expect(player().languageOffer?.status).toBe('ready')
    // Her × keeps the file found, for Voz, and looks no more (#3186).
    act(() => player().languageOffer?.close())
    expect(player().languageOffer?.status).toBe('ready')
    await act(() => vi.advanceTimersByTimeAsync(3_600_000))
    expect(asked).toHaveLength(3)
  } finally {
    vi.useRealTimers()
  }
})

it('stops looking for her language when it leaves the Wi-Fi (#2704)', async () => {
  vi.useFakeTimers()
  try {
    const { asked, connected } = await fellBack('wifi')
    connected.type = 'cellular'
    act(() => void connected.dispatchEvent(new Event('change')))
    await act(() => vi.advanceTimersByTimeAsync(3_600_000))
    expect(asked).toHaveLength(1)
  } finally {
    vi.useRealTimers()
  }
})

it('reopens the last file as hers only when she picked it (#2705)', async () => {
  const asked: Record<string, unknown>[] = []
  const ids = ['a'.repeat(64), 'b'.repeat(64)]
  vi.stubGlobal('fetch', async (path: string, init: RequestInit) => {
    if (!path.endsWith('resolver'))
      return Response.json({ position: 0, revisions: [0] })
    if (typeof init.body !== 'string')
      throw new Error('Expected a resolver body')
    const body = JSON.parse(init.body) as {
      from: number
      preferredFile?: string
    }
    asked.push(body)
    const n = body.preferredFile ? ids.indexOf(body.preferredFile) : body.from
    return Response.json({
      url: 'https://fixture.test/' + n,
      next: n + 1,
      fileId: ids[n],
      sources: [1, 2],
    })
  })
  const watch = async (
    use?: (player: ReturnType<typeof usePlayer>) => void,
  ) => {
    const { result, unmount } = renderHook(() =>
      usePlayer({ ...film, film: 'tt9000105' }, () => {}),
    )
    await act(() => result.current.play(0))
    if (use) {
      await act(async () => use(result.current))
      await act(async () =>
        result.current.replacement?.check(document.createElement('video')),
      )
    }
    await act(async () => {
      result.current.attach(document.createElement('video'))
    })
    await act(async () => result.current.recovered())
    unmount()
  }
  await watch()
  await watch((player) => void player.chooseSource(2))
  await watch()
  await watch()
  const first = asked.filter((body) => !body.manual)
  expect(first.map((b) => [b.preferredFile, b.pickedFile])).toEqual([
    [undefined, undefined],
    [ids[0], undefined],
    [ids[1], true],
    [ids[1], true],
  ])
})

it('counts the files in her language and goes on in another when she asks (#2703)', async () => {
  const waiting = Promise.withResolvers<object>()
  let avoiding = false
  const asked = germanFiles((from) => {
    if (avoiding) return opened(4, 'en')
    return from === 0 ? stepped(1) : waiting.promise
  })
  const { result } = renderHook(() =>
    usePlayer({ ...film, profile: originalProfile }, () => {}),
  )
  await act(async () => {
    void result.current.play(0)
  })
  expect(result.current.recovering).toBe(
    'Procurando em 3 fontes em alemão ao mesmo tempo · 1 descartada',
  )
  avoiding = true
  await act(async () => result.current.watchAnotherLanguage?.())
  expect(asked.at(-1)).toMatchObject({ avoidAudio: 'de', from: 0 })
  expect(result.current.source?.fileId).toBe('4')
  expect(result.current.source?.missed).toBeUndefined()
  expect(result.current.watchAnotherLanguage).toBeUndefined()
  // The late German file changes nothing.
  await act(async () => waiting.resolve(opened(2, 'de')))
  expect(result.current.source?.fileId).toBe('4')
})

it('plays the original track of a file with a dub, not the one the file starts (#2702)', async () => {
  vi.stubGlobal('fetch', async (path: string) =>
    path.endsWith('resolver')
      ? Response.json({
          url: 'https://fixture.test/movie.mp4',
          next: 1,
          sources: [1],
          originalAudio: ['de'],
        })
      : Response.json({ position: 0, revisions: [0] }),
  )
  const profile = { ...film.profile, preferredAudioLanguage: 'original' }
  const { result } = renderHook(() => usePlayer({ ...film, profile }, () => {}))
  await act(() => result.current.play(0))
  const video = document.createElement('video')
  const dub = { language: 'en', enabled: true }
  const original = { language: 'ger', enabled: false }
  Object.defineProperties(video, {
    audioTracks: {
      value: Object.assign(new EventTarget(), {
        length: 2,
        0: dub,
        1: original,
      }),
    },
    textTracks: { value: Object.assign(new EventTarget(), { length: 0 }) },
  })
  let detach: (() => void) | undefined
  await act(async () => {
    detach = result.current.attach(video)
  })
  await act(async () => video.dispatchEvent(new Event('loadedmetadata')))
  expect([dub.enabled, original.enabled]).toEqual([false, true])
  await act(async () => detach?.())
})

const episodeStart = {
  ...film,
  episode: { episodeId: 'tt9050713', season: 2, episode: 1, code: 'T2E1' },
}

function episodeSource() {
  return Response.json({
    url: 'https://fixture.test/movie.mp4',
    next: 1,
    sources: [1],
  })
}

function episodeVideo() {
  const video = document.createElement('video')
  const play = vi.spyOn(video, 'play').mockResolvedValue(undefined)
  let time = 0
  const seek = vi.fn<(at: number) => void>((at) => {
    time = at
  })
  Object.defineProperties(video, {
    readyState: { value: 4 },
    duration: { value: 6000 },
    currentTime: { get: () => time, set: seek },
  })
  return { video, seek, play }
}

it('waits for the episode checkpoint after resolution and seeks only to a different position', async () => {
  vi.useFakeTimers()
  vi.stubGlobal('fetch', async (path: string) => {
    const resolving = path.endsWith('resolver')
    await new Promise((done) => setTimeout(done, resolving ? 1000 : 1500))
    return resolving
      ? episodeSource()
      : Response.json({ position: 45000, revisions: [1] })
  })
  const { result } = renderHook(() => usePlayer(episodeStart, () => {}))
  let opening!: ReturnType<typeof result.current.play>
  await act(async () => {
    opening = result.current.play(0)
    await vi.advanceTimersByTimeAsync(2499)
  })
  expect(result.current.source).toBeUndefined()
  await act(async () => {
    await vi.advanceTimersByTimeAsync(1)
  })
  expect(result.current.source?.next).toBe(1)
  await opening
  const { video, seek, play } = episodeVideo()
  await act(async () => {
    const detach = result.current.attach(video)
    onTestFinished(() => detach?.())
  })
  await act(async () => {
    result.current.loaded(video, video.currentTime)
    result.current.loaded(video, video.currentTime)
  })
  expect(seek.mock.calls).toEqual([[45]])
  expect(play).toHaveBeenCalled()
})

async function changedDuringResolution(change: 'saved' | 'removed') {
  const source = Promise.withResolvers<Response>()
  const stale = Promise.withResolvers<Response>()
  let changed = false
  const viewers: string[][] = []
  vi.stubGlobal('fetch', async (path: string, init: RequestInit) => {
    if (path.endsWith('resolver')) return source.promise
    if (!path.endsWith('posicao')) return Response.json({})
    if (typeof init.body !== 'string') throw new Error('Missing position body')
    const body = JSON.parse(init.body) as { attendees: string[] }
    viewers.push(body.attendees)
    if (!changed) return stale.promise
    return change === 'removed'
      ? Response.json({ error: 'left' }, { status: 401 })
      : Response.json({ position: 0, revisions: [1, 2] })
  })
  const shared = {
    session: 'evening',
    viewers: [
      { person: 'bruno', name: 'Bruno' },
      { person: 'ana', name: 'Ana' },
    ],
  }
  const { result } = renderHook(() =>
    usePlayer({ ...episodeStart, shared }, () => {}),
  )
  let opening!: ReturnType<typeof result.current.play>
  await act(async () => {
    opening = result.current.play(0)
  })
  await act(async () => {
    changed = true
    source.resolve(episodeSource())
  })
  await act(async () => {
    stale.resolve(Response.json({ position: 9000, revisions: [1, 1] }))
    await opening
  })
  expect(viewers).toEqual([['bruno', 'ana']])
  return result
}

it('refuses playback when a participant was removed during resolution', async () => {
  const result = await changedDuringResolution('removed')
  expect(result.current.source).toBeUndefined()
  expect(result.current.failure?.refused).toBe(true)
})

it('uses the newer checkpoint and preserves the first manual seek', async () => {
  const result = await changedDuringResolution('saved')
  expect(result.current.source?.next).toBe(1)
  const { video, seek } = episodeVideo()
  await act(async () => {
    const detach = result.current.attach(video)
    onTestFinished(() => detach?.())
  })
  await act(async () => {
    result.current.loaded(video)
    video.currentTime = 32
    result.current.seeking(video)
    result.current.seeked(video)
  })
  expect(seek.mock.calls).toEqual([[32]])
})

it('keeps the episode hidden when its checkpoint fails', async () => {
  vi.stubGlobal('fetch', async (path: string) =>
    path.endsWith('resolver')
      ? episodeSource()
      : Response.json({}, { status: 503 }),
  )
  const { result } = renderHook(() => usePlayer(episodeStart, () => {}))
  await act(() => result.current.play(0))
  expect(result.current.source).toBeUndefined()
  expect(result.current.failure?.position).toBe(true)
})

function pendingPosition() {
  const position = Promise.withResolvers<Response>()
  let signal: AbortSignal | null | undefined
  vi.stubGlobal('fetch', async (path: string, init: RequestInit) => {
    if (path.endsWith('resolver')) return episodeSource()
    if (!path.endsWith('posicao')) return Response.json({})
    signal = init.signal
    return position.promise
  })
  return { position, aborted: () => signal?.aborted }
}

it('cancels the position read when a supplied file replaces the episode', async () => {
  const { position, aborted } = pendingPosition()
  const { result } = renderHook(() => usePlayer(episodeStart, () => {}))
  await act(async () => {
    void result.current.play(0)
  })
  expect(aborted()).toBe(false)
  await act(async () => result.current.supply('blob:fixture'))
  expect(aborted()).toBe(true)
  await act(async () => {
    position.resolve(Response.json({ position: 88000, revisions: [1] }))
  })
  expect(result.current.source?.url).toBe('blob:fixture')
})

it('discards a late checkpoint when the same viewers change sessions', async () => {
  const { position, aborted } = pendingPosition()
  const { result, rerender } = renderHook(
    (session: string) =>
      usePlayer(
        {
          ...episodeStart,
          shared: { session, viewers: [{ person: 'bruno', name: 'Bruno' }] },
        },
        () => {},
      ),
    { initialProps: 'first' },
  )
  await act(async () => {
    void result.current.play(0)
  })
  expect(aborted()).toBe(false)
  rerender('second')
  expect(aborted()).toBe(true)
  await act(async () => {
    position.resolve(Response.json({ position: 88000, revisions: [1] }))
  })
  expect(result.current.source).toBeUndefined()
})

/** A film that plays, whose position saves answer `save`. */
async function savesWith(save: () => Response, shared: boolean) {
  let writes = 0
  vi.stubGlobal('fetch', async (path: string, init: RequestInit) => {
    if (path.endsWith('resolver'))
      return Response.json({
        url: 'https://fixture.test/movie.mp4',
        next: 1,
        sources: [1],
        remaining: 0,
      })
    if (typeof init.body !== 'string' || !init.body.includes('checkpoint'))
      return Response.json({ position: 0, revisions: [0] })
    writes++
    return save()
  })
  const { result } = renderHook(() =>
    usePlayer(
      {
        ...film,
        shared: shared
          ? {
              session: 'evening',
              viewers: [{ person: 'bruno', name: 'Bruno' }],
            }
          : undefined,
      },
      () => {},
    ),
  )
  await act(() => result.current.play(0))
  const video = document.createElement('video')
  Object.defineProperties(video, {
    readyState: { value: 4 },
    currentTime: { value: 0, writable: true },
    duration: { value: 6000 },
  })
  let detach: (() => void) | undefined
  await act(async () => {
    detach = result.current.attach(video)
  })
  await act(async () => {
    video.dispatchEvent(new Event('loadedmetadata'))
    result.current.loaded(video)
    video.currentTime = 90
  })
  // One of the moments that save, as a pause does.
  await act(async () => window.dispatchEvent(new Event('online')))
  expect(writes).toBe(1)
  return { result, detach }
}

it.each([
  [true, 'Este navegador não está mais na Casa.', ['signin']],
  [false, 'Você não está mais nesta Casa.', []],
])(
  'ends the film when the Casa took her out (shared browser: %s)',
  async (shared, message, actions) => {
    const { result, detach } = await savesWith(
      () => Response.json({ error: 'left' }, { status: 401 }),
      shared,
    )
    expect(result.current.source).toBeUndefined()
    expect(result.current.failure?.message).toContain(message)
    expect(result.current.failure?.actions).toEqual(actions)
    await act(async () => detach?.())
  },
)

it.each([
  [
    'a session the server forgot',
    () => Response.json({ error: 'unauthorized' }, { status: 401 }),
  ],
  ['a server that is down', () => new Response('<html>', { status: 503 })],
  [
    'a lost network',
    (): Response => {
      throw new TypeError('Failed to fetch')
    },
  ],
])('keeps the film playing through %s', async (_, save) => {
  const { result, detach } = await savesWith(save, true)
  expect(result.current.source?.url).toBe('https://fixture.test/movie.mp4')
  expect(result.current.failure).toBeUndefined()
  await act(async () => detach?.())
})

it.each(['en', null])(
  'keeps a manual subtitle choice (%s) across replacement before first motion',
  async (choice) => {
    vi.stubGlobal('fetch', async (path: string) =>
      path.endsWith('resolver')
        ? episodeSource()
        : Response.json({ position: 0, revisions: [0] }),
    )
    const { result } = renderHook(() => usePlayer(film, () => {}))
    await act(() => result.current.play(0))
    async function attach() {
      const video = document.createElement('video')
      const tracks = ['en', 'pt-BR'].map((language) => ({
        language,
        kind: 'subtitles',
        mode: 'disabled',
      }))
      const text = Object.assign(new EventTarget(), tracks, { length: 2 })
      Object.defineProperties(video, {
        textTracks: { value: text },
        readyState: { value: 4 },
      })
      let detach: (() => void) | undefined
      await act(async () => {
        detach = result.current.attach(video)
      })
      return { tracks, text, detach }
    }
    const first = await attach()
    expect(first.tracks.map((t) => t.mode)).toEqual(['disabled', 'showing'])
    for (const track of first.tracks)
      track.mode = track.language === choice ? 'showing' : 'disabled'
    first.text.dispatchEvent(new Event('change'))
    await act(async () => first.detach?.())
    const next = await attach()
    expect(next.tracks.map((t) => t.mode)).toEqual([
      choice ? 'showing' : 'disabled',
      'disabled',
    ])
    await act(async () => next.detach?.())
  },
)

it.each(['showing', 'disabled'])(
  'hands off the current external subtitle choice (%s)',
  async (mode) => {
    const url = '/api/legendas/0123456789abcdef0123456789abcdef.vtt'
    vi.stubGlobal('fetch', async (path: string) =>
      path.endsWith('resolver')
        ? Response.json({
            url: 'https://fixture.test/movie.mkv',
            next: 1,
            sources: [1],
            remaining: 0,
            subtitles: [{ language: 'pt-BR', match: 'imdb', url }],
          })
        : Response.json({ position: 2220000, revisions: [0] }),
    )
    const { result } = renderHook(() => usePlayer(film, () => {}))
    await act(() => result.current.play(0))
    const video = document.createElement('video')
    const track = {
      id: 'finder-imdb-0',
      kind: 'subtitles',
      language: 'pt-BR',
      mode: 'disabled',
    }
    const tracks = Object.assign(new EventTarget(), { length: 1, 0: track })
    Object.defineProperties(video, {
      textTracks: { value: tracks },
      readyState: { value: 4 },
      currentTime: { value: 0, writable: true },
    })
    let detach: (() => void) | undefined
    await act(async () => {
      detach = result.current.attach(video)
      result.current.loaded(video)
      video.pause()
    })
    await act(async () => {
      track.mode = 'showing'
      tracks.dispatchEvent(new Event('change'))
      track.mode = mode
      tracks.dispatchEvent(new Event('change'))
    })
    await act(() => result.current.play(1, true))
    expect(result.current.failure?.resume).toEqual({
      position: 2220000,
      paused: true,
      subtitles: mode === 'showing' ? 'pt-BR' : null,
      subtitleUrl: mode === 'showing' ? url : undefined,
    })
    await act(async () => detach?.())
  },
)

it.each([4, 5])(
  'tries source %i once and shares its result with duplicates after refreshing within the quality limit',
  async (chosen) => {
    const attempts: number[] = []
    const sourceDetails = [
      'playing',
      'large',
      'alternative',
      'manual',
      'manual',
      'playing',
    ].map((fileId, i) => ({
      next: i + 1,
      fileId,
      audio: ['fr'],
      resolution: i === 1 ? 1080 : 720,
    }))
    vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
      if (!url.endsWith('resolver')) return Response.json({ position: 13 })
      if (typeof init.body !== 'string')
        throw new Error('Expected a resolver body')
      const { from } = JSON.parse(init.body) as { from: number }
      if (from) {
        attempts.push(from + 1)
        return Response.json({ error: 'no_source' }, { status: 404 })
      }
      return Response.json({
        url: 'https://fixture.test/start',
        next: 1,
        fileId: 'playing',
        sources: [1, 2, 3, 4, 5, 6],
        sourceDetails,
      })
    })
    const { result } = renderHook(() => usePlayer(film, () => {}))
    await act(() => result.current.play(0))
    await act(() => result.current.chooseSource(chosen, 'fr'))
    expect(attempts).toEqual([chosen, 3])
    expect(result.current.audioResults).toEqual({
      3: 'missing',
      4: 'missing',
      5: 'missing',
    })
    expect(result.current.source?.next).toBe(1)
  },
)

it('offers ambiguous audio but excludes a known mismatch after the last fresh file fails', async () => {
  const details = [['en'], ['de', 'en'], ['de'], ['de']].map((audio, i) => ({
    next: i + 1,
    fileId: String(i + 1),
    audio,
  }))
  let refreshed = false
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    if (!url.endsWith('resolver')) return Response.json({ position: 13 })
    if (typeof init.body !== 'string')
      throw new Error('Expected a resolver body')
    const { from, refresh } = JSON.parse(init.body) as {
      from: number
      refresh?: boolean
    }
    if (refresh) refreshed = true
    const sourceDetails = refreshed ? details : details.slice(0, 3)
    return Response.json({
      ...details[from],
      url: 'https://fixture.test/' + from,
      sources: sourceDetails.map((d) => d.next),
      sourceDetails,
    })
  })
  const { result } = renderHook(() => usePlayer(film, () => {}))
  await act(() => result.current.play(0))
  await act(async () => {
    void result.current.chooseSource(2, 'de')
  })
  await act(async () =>
    result.current.replacement?.check(document.createElement('video')),
  )
  const video = document.createElement('video')
  Object.defineProperty(video, 'audioTracks', { value: [{ language: 'en' }] })
  await act(async () => result.current.replacement?.check(video))
  expect(result.current.vlc).toBeUndefined()
  expect(result.current.replacement?.source.next).toBe(4)
  await act(async () => result.current.replacement?.check())
  expect(result.current.vlc?.files.map((d) => d.next)).toEqual([2, 4])
})

it.each(['browser', 'vlc'])(
  'keeps all aliases restricted after a %s refusal and another choice',
  async (path) => {
    const sourceDetails = ['playing', 'blocked', 'blocked', 'other'].map(
      (fileId, i) => ({
        next: i + 1,
        fileId,
        audio: [i ? 'de' : 'en'],
      }),
    )
    let attempts = 0
    vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
      if (!url.endsWith('resolver')) return Response.json({ position: 13 })
      if (typeof init.body !== 'string')
        throw new Error('Expected a resolver body')
      const { from } = JSON.parse(init.body) as { from: number }
      if (from === 1 && (++attempts > 1 || path === 'browser'))
        return Response.json({ error: 'file_restricted' }, { status: 451 })
      return Response.json({
        ...sourceDetails[from],
        url: 'https://fixture.test/' + from,
        sources: [1, 2, 3, 4],
        sourceDetails,
      })
    })
    const { result } = renderHook(() => usePlayer(film, () => {}))
    await act(() => result.current.play(0))
    await act(async () => {
      void result.current.chooseSource(2, 'de')
    })
    if (path === 'vlc') {
      act(() => result.current.endSearch?.())
      const vlc = result.current.vlc!
      await act(async () => {
        await vlc.verify(
          vlc.files[0],
          new AbortController().signal,
          vlc.resume(),
        )
      })
    }
    expect(result.current.source?.sources).toEqual([1, 4])
    await act(async () => {
      void result.current.chooseSource(4, 'de')
    })
    await act(async () =>
      result.current.replacement?.check(document.createElement('video')),
    )
    expect(result.current.audioResults).toMatchObject({
      2: 'restricted',
      3: 'restricted',
    })
    expect(result.current.source?.sources).toEqual([1, 4])
  },
)

it('retains VLC choices during an outage and removes vanished, replaced and wrong-language files', async () => {
  const sourceDetails = ['en', 'de', 'de', 'de'].map((tag, i) => ({
    next: i + 1,
    fileId: String(i + 1),
    audio: [tag],
  }))
  let verifying = false
  let outage = true
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    if (!url.endsWith('resolver')) return Response.json({ position: 13 })
    if (typeof init.body !== 'string')
      throw new Error('Expected a resolver body')
    const { from } = JSON.parse(init.body) as { from: number }
    if (verifying && outage)
      return Response.json({ error: 'provider_unavailable' }, { status: 502 })
    if (verifying && from === 1)
      return Response.json({ error: 'no_source' }, { status: 404 })
    return Response.json({
      ...sourceDetails[from],
      url: 'https://fixture.test/' + from,
      sources: [1, 2, 3, 4],
      sourceDetails,
      ...(verifying && (from === 2 ? { fileId: 'other' } : { audio: ['fr'] })),
    })
  })
  const { result } = renderHook(() => usePlayer(film, () => {}))
  await act(() => result.current.play(0))
  await act(async () => {
    void result.current.chooseSource(2, 'de')
  })
  act(() => result.current.endSearch?.())
  verifying = true
  const verify = () =>
    act(async () => {
      const vlc = result.current.vlc!
      await vlc.verify(vlc.files[0], new AbortController().signal, vlc.resume())
    })
  await verify()
  expect(result.current.vlc?.files).toHaveLength(3)
  outage = false
  for (const remaining of [2, 1, 0]) {
    await verify()
    expect(result.current.vlc?.files).toHaveLength(remaining)
  }
})

const ANDROID = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) Mobile'

it('offers the app for a chosen language whose files did not play in this browser, on an Android phone', async () => {
  vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(ANDROID)
  const sourceDetails = ['en', 'de', 'de'].map((tag, i) => ({
    next: i + 1,
    fileId: String(i + 1),
    audio: [tag],
  }))
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    if (!url.endsWith('resolver')) return Response.json({ position: 13 })
    if (typeof init.body !== 'string')
      throw new Error('Expected a resolver body')
    const { from, refresh } = JSON.parse(init.body) as {
      from: number
      refresh?: boolean
    }
    if (refresh) return Response.json({ sources: [1, 2, 3], sourceDetails })
    return Response.json({
      ...sourceDetails[from],
      url: 'https://fixture.test/' + from,
      sources: [1, 2, 3],
      sourceDetails,
    })
  })
  const { result } = renderHook(() => usePlayer(film, () => {}))
  await act(() => result.current.play(0))
  expect(result.current.preferredInApp).toBeUndefined()
  await act(async () => {
    void result.current.chooseSource(2, 'de')
  })
  // Neither German file opens in this browser.
  await act(async () => result.current.replacement?.check())
  await act(async () => result.current.replacement?.check())
  expect(result.current.source?.next).toBe(1)
  expect(result.current.preferredInApp?.language).toBe('de')
  expect(result.current.vlc?.files.map((d) => d.next)).toEqual([2, 3])
})

it('keeps VLC alone for a chosen language that is missing, not unplayable here', async () => {
  vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(ANDROID)
  const sourceDetails = ['en', 'de'].map((tag, i) => ({
    next: i + 1,
    fileId: String(i + 1),
    audio: [tag],
  }))
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    if (!url.endsWith('resolver')) return Response.json({ position: 13 })
    if (typeof init.body !== 'string')
      throw new Error('Expected a resolver body')
    const { from, refresh } = JSON.parse(init.body) as {
      from: number
      refresh?: boolean
    }
    if (refresh) return Response.json({ sources: [1, 2], sourceDetails })
    if (from === 1)
      return Response.json({ error: 'no_source' }, { status: 404 })
    return Response.json({
      ...sourceDetails[from],
      url: 'https://fixture.test/' + from,
      sources: [1, 2],
      sourceDetails,
    })
  })
  const { result } = renderHook(() => usePlayer(film, () => {}))
  await act(() => result.current.play(0))
  await act(() => result.current.chooseSource(2, 'de'))
  expect(result.current.source?.next).toBe(1)
  expect(result.current.preferredInApp).toBeUndefined()
})

it.each([4, 5])(
  'prepares both German replacements and plays file %i after the language grace period',
  async (winner) => {
    vi.useFakeTimers()
    try {
      const sourceDetails = ['en', 'de', 'en', 'de', 'de'].map((tag, i) => ({
        next: i + 1,
        fileId: String(i + 1),
        audio: [tag],
      }))
      const waiting: number[] = []
      let open!: () => void
      const gate = new Promise<void>((done) => (open = done))
      vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
        if (!url.endsWith('resolver')) return Response.json({ position: 13 })
        if (typeof init.body !== 'string')
          throw new Error('Expected a resolver body')
        const { from } = JSON.parse(init.body) as { from: number }
        if (from === 1)
          return Response.json({ error: 'no_source' }, { status: 404 })
        if (from) {
          waiting.push(from + 1)
          if (from === 3) await gate
        }
        return Response.json({
          ...sourceDetails[from],
          url: 'https://fixture.test/' + from,
          sources: [1, 2, 3, 4, 5],
          sourceDetails,
        })
      })
      const { result } = renderHook(() => usePlayer(film, () => {}))
      await act(() => result.current.play(0))
      await act(async () => {
        void result.current.chooseSource(2, 'de')
      })
      // Neither English file is prepared, and both German ones are at once.
      expect(waiting).toEqual([4, 5])
      expect(result.current.replacement).toBeUndefined()
      if (winner === 4) await act(async () => open())
      else
        await act(async () => {
          await vi.advanceTimersByTimeAsync(5000)
        })
      expect(result.current.replacement?.source.next).toBe(winner)
      await act(async () =>
        result.current.replacement?.check(document.createElement('video')),
      )
      expect(result.current.source?.next).toBe(winner)
      expect(result.current.audioResults[2]).toBe('missing')
    } finally {
      vi.useRealTimers()
    }
  },
)

it('without Real-Debrid, says this browser cannot reach the sources in the language asked for, and offers the app (#2638)', async () => {
  vi.stubGlobal('fetch', async (url: string) => {
    if (url.startsWith('http://127.0.0.1')) throw new TypeError('refused')
    if (!url.endsWith('resolver')) return Response.json({ position: 0 })
    return Response.json(
      {
        error: 'torrent_only',
        language: 'de',
        torrents: [
          {
            next: 1,
            magnet: 'magnet:?xt=urn:btih:' + 'a'.repeat(40),
            resolution: 1080,
            audio: ['de', 'en'],
            reason: 'peers',
          },
        ],
      },
      { status: 422 },
    )
  })
  const user = userEvent.setup()
  render(<FilmPlayer {...film} />)
  await user.click(screen.getByRole('button', { name: /Assistir filme/ }))
  expect(
    await screen.findByText(
      /^Este navegador não alcança as fontes com áudio em alemão deste título\./,
    ),
  ).toBeTruthy()
  expect(screen.getByRole('link', { name: 'Abrir no app' })).toBeTruthy()
})

it('says that the debrid did not answer, and nothing of the browser or of a language', async () => {
  vi.stubGlobal('fetch', async (url: string) => {
    if (url.startsWith('http://127.0.0.1')) throw new TypeError('refused')
    if (!url.endsWith('resolver')) return Response.json({ position: 0 })
    // Every file took longer than the 15 s of a request (#4669).
    const failed = { error: 'torrent_only', debrid: 'provider_unavailable' }
    const magnet = 'magnet:?xt=urn:btih:' + 'a'.repeat(40)
    const torrents = [{ next: 1, magnet, audio: ['de'], reason: 'peers' }]
    return Response.json(
      { ...failed, language: 'de', torrents },
      { status: 422 },
    )
  })
  render(<FilmPlayer {...film} />)
  const start = screen.getByRole('button', { name: /Assistir filme/ })
  await userEvent.setup().click(start)
  const said = await screen.findByText(
    /^O serviço de debrid não respondeu\. .*tente daqui a alguns minutos\.$/,
  )
  expect(said.closest('[role=alert]')?.textContent ?? '').not.toMatch(
    /navegador não alcança|alemão deste título/,
  )
  // The app may still play it by peers.
  expect(screen.getByRole('link', { name: 'Abrir no app' })).toBeTruthy()
})

/** The torrent list (#2639), the second Fonte with `reason`. */
const fonteListing = (reason: string) =>
  Response.json(
    {
      error: 'torrent_only',
      torrents: [
        {
          next: 1,
          magnet: 'magnet:?xt=urn:btih:' + 'a'.repeat(40),
          resolution: 1080,
          audio: ['de', 'en'],
          reason: 'peers',
        },
        {
          next: 2,
          magnet: 'magnet:?xt=urn:btih:' + 'b'.repeat(40),
          resolution: 720,
          audio: [],
          reason,
        },
      ],
    },
    { status: 422 },
  )

it('tries a Fonte the viewer taps in the player, with its state and reason under it (#2639)', async () => {
  let answer: (response: Response) => void = () => {}
  const asked: { from?: number; manual?: boolean }[] = []
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    if (url.startsWith('http://127.0.0.1')) throw new TypeError('refused')
    if (!url.endsWith('resolver')) return Response.json({ position: 0 })
    if (asksForList(url, init)) return Response.json({})
    asked.push(JSON.parse(init?.body as string) as (typeof asked)[number])
    if (asked.length === 1) return fonteListing('peers')
    return new Promise<Response>((resolve) => (answer = resolve))
  })
  const user = userEvent.setup()
  render(<FilmPlayer {...film} />)
  await user.click(screen.getByRole('button', { name: /Assistir filme/ }))
  await user.click(await screen.findByText('Trocar fonte'))
  const first = screen.getByRole('button', { name: /^Fonte 1/ })
  expect(first.textContent).toContain('áudio em alemão e inglês')
  expect(first.textContent).toContain(
    'Sem conexão com esta fonte pelo navegador',
  )
  const second = screen.getByRole('button', { name: /Fonte 2/ })
  expect(second.textContent).toContain('áudio não informado')
  // The magnet stays, as a second way out.
  const outside = screen.getAllByRole('link', {
    name: 'Abrir em app de torrent',
  })
  expect(outside.map((link) => link.getAttribute('href'))).toEqual([
    'magnet:?xt=urn:btih:' + 'a'.repeat(40),
    'magnet:?xt=urn:btih:' + 'b'.repeat(40),
  ])

  await user.click(second)
  // Chosen at once, and loading while the player tries it.
  const chosen = screen.getByRole('button', { name: /Fonte 2/ })
  expect(chosen.getAttribute('aria-pressed')).toBe('true')
  expect(chosen.getAttribute('aria-busy')).toBe('true')
  expect(asked.at(-1)).toMatchObject({ from: 1, manual: true })
  await act(async () => answer(fonteListing('format')))
  const failed = screen.getByRole('button', { name: /Fonte 2/ })
  expect(failed.getAttribute('aria-busy')).toBeNull()
  expect(failed.getAttribute('aria-pressed')).toBe('true')
  expect(screen.getAllByRole('alert').map((a) => a.textContent)).toContain(
    'Fonte 2 · Formato não suportado neste navegador',
  )
})

/** The site's reports of its plays (#3236), the resolver never answering. */
function endlessSearch() {
  const plays: { stages: object; keepalive?: boolean }[] = []
  vi.stubGlobal('fetch', (url: string, init: RequestInit) => {
    if (!url.endsWith('desfecho')) return new Promise(() => undefined)
    const body = JSON.parse(init.body as string) as { stages?: object }
    if (body.stages)
      plays.push({ stages: body.stages, keepalive: init.keepalive })
    return Promise.resolve(new Response(null, { status: 204 }))
  })
  return plays
}
const leftOnce = [
  { stages: { left: expect.any(Number) as number }, keepalive: true },
]

it.each(['closes the page', 'goes to another page', 'cancels'])(
  'tells how long she waited when she %s before the first frame, once (#3236)',
  async (how) => {
    const plays = endlessSearch()
    const player = renderHook(() => usePlayer(film, () => {}))
    act(() => void player.result.current.play(0))
    expect(plays).toEqual([])
    if (how === 'closes the page') window.dispatchEvent(new Event('pagehide'))
    if (how === 'cancels') act(() => player.result.current.stopRecovery(false))
    player.unmount()
    expect(plays).toEqual(leftOnce)
  },
)

it('a page left with nothing on its way tells of no play (#3236)', () => {
  const plays = endlessSearch()
  renderHook(() => usePlayer(film, () => {})).unmount()
  expect(plays).toEqual([])
})

/** A resolver that asks the Termos de reprodução (#2611) until they are
 * accepted, then finds no source; what the page posted, in order. */
function termsServer() {
  const posted: { url: string; body: unknown }[] = []
  let accepted = false
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    if (asksForList(url, init) || tellsStart(init)) return Response.json({})
    const body: unknown =
      typeof init.body === 'string' ? JSON.parse(init.body) : null
    posted.push({ url, body })
    if (url.endsWith('termos-reproducao')) {
      accepted = true
      return Response.json({})
    }
    if (!url.endsWith('resolver')) return Response.json({ position: 0 })
    return accepted
      ? Response.json({ error: 'no_source' }, { status: 404 })
      : Response.json({ error: 'playback_terms' }, { status: 403 })
  })
  return posted
}

it('asks the Termos de reprodução in place of the first play, and the same play goes on once she accepts', async () => {
  const posted = termsServer()
  render(<FilmPlayer {...film} />)
  const user = userEvent.setup()
  await user.click(screen.getByRole('button', { name: 'Assistir filme' }))
  const dialog = await screen.findByRole('dialog', {
    name: PLAYBACK_TERMS.title,
  })
  expect(dialog.textContent).toContain(PLAYBACK_TERMS.text[1])
  expect(screen.queryByRole('alert')).toBeNull()

  await user.click(screen.getByRole('button', { name: 'Aceito' }))
  await screen.findByRole('alert')
  expect(posted.map((p) => p.url)).toEqual([
    '/api/tv/resolver',
    '/api/tv/termos-reproducao',
    '/api/tv/resolver',
    // How long it took to fail (#3236); the refusal before it was no failure.
    '/api/tv/desfecho',
  ])
  expect(posted[1].body).toEqual({
    household: 'home',
    person: 'bruno',
    version: PLAYBACK_TERMS.version,
  })
  expect(screen.queryByRole('dialog')).toBeNull()
})

it('goes back without playing when she declines the Termos de reprodução', async () => {
  const posted = termsServer()
  render(<FilmPlayer {...film} />)
  const user = userEvent.setup()
  await user.click(screen.getByRole('button', { name: 'Assistir filme' }))
  await screen.findByRole('dialog', { name: PLAYBACK_TERMS.title })
  await user.click(screen.getByRole('button', { name: 'Agora não' }))
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(screen.queryByRole('alert')).toBeNull()
  expect(screen.getByRole('button', { name: 'Assistir filme' })).toBeTruthy()
  expect(posted.map((p) => p.url)).toEqual(['/api/tv/resolver'])
})

it('a revision refusal ends progress ownership even when the browser reconnects', async () => {
  const refuse = vi.fn<() => Response>(() => Response.json({}, { status: 400 }))
  const { result, detach } = await savesWith(refuse, false)
  await act(async () => window.dispatchEvent(new Event('online')))
  expect(result.current.toTv.ready()).toBe(false)
  await act(async () => detach?.())
  expect(refuse).toHaveBeenCalledOnce()
})

it('never prepares a known dead end beside the next file after a player failure', async () => {
  const asked = germanFiles((from) => ({
    ...opened(from + 1, 'de'),
    sourceDetails: [1, 2, 3].map((next) => ({
      next,
      fileId: String(next),
      audio: ['de'],
      unplayable: next === 2,
    })),
  }))
  const { result } = renderHook(() =>
    usePlayer({ ...film, profile: originalProfile }, () => {}),
  )
  await act(() => result.current.play(0))
  await act(() => result.current.play(1, true))
  expect(asked[0]).toMatchObject({ capabilities: { skipUnplayable: true } })
  expect(asked.map((body) => body.expectedFile)).not.toContain('2')
  expect(result.current.source?.fileId).toBe('3')
})

it.each(['download', 'empty', 'renderer', 'missing'])(
  'recovers a failed subtitle (%s) in place and respects a manual choice',
  async (reason) => {
    const offers = ['a', 'a', 'b', 'c'].map((file) => ({
      language: 'pt-BR',
      match: 'imdb',
      url: '/api/legendas/' + file + '.vtt',
    }))
    vi.stubGlobal('fetch', async (path: string) =>
      path.endsWith('resolver')
        ? Response.json({
            url: 'https://fixture.test/movie.mp4',
            next: 1,
            sources: [1],
            remaining: 0,
            subtitles: offers,
          })
        : Response.json({ position: 0, revisions: [0] }),
    )
    const { result } = renderHook(() => usePlayer(film, () => {}))
    await act(() => result.current.play(0))
    const video = document.createElement('video')
    const tracks = offers.map((_, index) =>
      Object.assign(new EventTarget(), {
        id: 'finder-imdb-' + index,
        kind: 'subtitles',
        language: 'pt-BR',
        mode: 'disabled',
      }),
    )
    const text = Object.assign(new EventTarget(), tracks, {
      length: tracks.length,
    })
    const audio = Object.assign(new EventTarget(), {
      length: 1,
      0: { language: 'ja', enabled: true },
    })
    Object.defineProperties(video, {
      textTracks: { value: text },
      audioTracks: { value: audio },
      readyState: { value: 4, writable: true },
      paused: { value: false, writable: true },
      currentTime: { value: 45, writable: true },
    })
    let detach: (() => void) | undefined
    await act(async () => {
      detach = result.current.attach(video)
      result.current.loaded(video)
    })
    const elements = Array.from(video.querySelectorAll('track'))
    expect(elements).toHaveLength(4)
    elements.forEach((element, index) =>
      Object.defineProperty(element, 'track', { value: tracks[index] }),
    )
    video.currentTime = 45
    const modes = () => tracks.map((track) => track.mode)
    expect(modes()[0]).toBe('showing')
    const cue = {
      startTime: 44,
      endTime: 48,
      text: 'Olá',
      line: 'auto',
      position: 'auto',
      getCueAsHTML: () => document.createTextNode('Olá'),
    }
    Object.assign(tracks[0]!, {
      cues:
        reason === 'renderer' || reason === 'missing'
          ? [
              {
                ...cue,
                track: tracks[0],
                getCueAsHTML() {
                  if (reason === 'missing') return document.createTextNode('')
                  throw new Error('private')
                },
              },
            ]
          : [],
    })
    Object.assign(tracks[2]!, { cues: [cue] })
    render(
      <SubtitleCues
        video={video}
        room={{ top: 0, bottom: 0 }}
        appearance={appearanceOf(film.profile)}
        sample={false}
      />,
    )
    if (reason === 'missing') {
      async function tick(time: number, state = 4, paused = false) {
        expect(modes()[0]).toBe('showing')
        await act(async () => {
          Object.assign(video, { currentTime: time, readyState: state, paused })
          video.dispatchEvent(new Event('timeupdate'))
        })
      }
      for (const time of [45, 45.25, 45.5, 45.75]) await tick(time, 2)
      for (const time of [45.75, 46, 46.25, 46.5]) await tick(time, 4, true)
      await tick(46.75)
      await tick(47)
      video.dispatchEvent(new Event('seeking'))
      await tick(44.5)
      await tick(44.75)
      await tick(45)
    } else if (reason !== 'renderer')
      await act(async () => {
        elements[0]!.dispatchEvent(
          new Event(reason === 'empty' ? 'load' : 'error'),
        )
      })
    await act(async () => {
      text.dispatchEvent(new Event('change'))
    })
    expect(screen.getByText('Olá')).toBeTruthy()
    expect(modes()).toEqual(['disabled', 'disabled', 'showing', 'disabled'])
    expect(audio[0].enabled).toBe(true)
    expect(video.currentTime).toBe(45)
    await act(async () => {
      tracks[2]!.mode = 'disabled'
      tracks[3]!.mode = 'showing'
      text.dispatchEvent(new Event('change'))
      elements[2]!.dispatchEvent(new Event('error'))
      elements[3]!.dispatchEvent(new Event('error'))
    })
    expect(modes()[3]).toBe('showing')
    await act(async () => detach?.())
  },
)

/** The `file`th file the server gives, with another after the first if there are
 * `two`. */
const nextFile = (file: number, two: boolean) =>
  Response.json({
    url: 'https://fixture.test/movie-' + file + '.mp4',
    fileId: (file === 1 ? 'b' : 'c').repeat(64),
    fileLines: 'e'.repeat(32),
    next: file,
    sources: two ? [1, 2] : [1],
    remaining: two && file === 1 ? 1 : 0,
  })

/** A film whose subtitle search answers as `search` says, and the video of
 * each time it is put on screen. */
async function searchedFilm(
  search: (
    signal: AbortSignal,
    turn: number,
    initial: boolean,
  ) => Promise<Response>,
  align?: () => Response,
) {
  let searches = 0
  let file = 0
  vi.stubGlobal('fetch', async (path: string, init?: RequestInit) => {
    if (path.endsWith('resolver')) return nextFile(++file, Boolean(align))
    if (path.endsWith('legendas')) {
      if (typeof init?.body !== 'string') throw new Error('Expected JSON')
      const body = JSON.parse(init.body) as {
        initialSubtitles?: boolean
        alignment?: object
      }
      if (body.alignment && align) return align()
      return search(init.signal!, ++searches, body.initialSubtitles === true)
    }
    return Response.json({ position: 0, revisions: [0] })
  })
  const { result } = renderHook(() => usePlayer(film, () => {}))
  await act(() => result.current.play(0))
  return {
    async changeFile() {
      await act(() => result.current.play(1, true))
      return result.current.source?.fileId
    },
    sync: () => result.current.subtitleSync,
    searches: () => searches,
    async show() {
      const video = document.createElement('video')
      Object.defineProperties(video, {
        textTracks: { value: Object.assign(new EventTarget(), { length: 0 }) },
        readyState: { value: 4 },
        currentTime: { value: 0, writable: true },
      })
      await act(async () => {
        result.current.attach(video)
        result.current.loaded(video)
      })
      return video
    },
  }
}

it('asks for the subtitles again when another element takes the film before they came (#6039)', async () => {
  const film = await searchedFilm((signal, turn) =>
    turn > 1
      ? Promise.resolve(
          Response.json({
            subtitles: [
              { language: 'pt-BR', match: 'hash', url: '/api/legendas/a.vtt' },
            ],
          }),
        )
      : new Promise((_, reject) =>
          signal.addEventListener('abort', () =>
            reject(signal.reason as Error),
          ),
        ),
  )
  await film.show()
  expect(film.searches()).toBe(1)
  const video = await film.show()
  expect(video.querySelectorAll('track')).toHaveLength(1)
  expect(film.searches()).toBe(2)
})

it('keeps a search that found no subtitles, whatever element plays the film (#6039)', async () => {
  const film = await searchedFilm(async () => Response.json({ subtitles: [] }))
  await film.show()
  const video = await film.show()
  expect(film.searches()).toBe(1)
  expect(video.querySelectorAll('track')).toHaveLength(0)
})

it('keeps the current cue correction when more subtitles arrive but drops it for another file', async () => {
  const later = Promise.withResolvers<Response>()
  const first = {
    language: 'pt-BR',
    match: 'imdb',
    url: '/api/legendas/' + 'a'.repeat(32) + '.vtt',
  }
  const align = vi
    .fn<() => Response>(() => Response.json({ answer: 'unsure' }))
    .mockReturnValueOnce(
      Response.json({
        answer: 'fitted',
        alignment: { ratio: 1, offset: -3000 },
      }),
    )
  const playing = await searchedFilm(async (_, turn) => {
    if (turn === 1) return Response.json({ subtitles: [first], more: true })
    if (turn === 2) return later.promise
    return Response.json({ subtitles: [] })
  }, align)
  const video = await playing.show()
  const cue = { startTime: 10, endTime: 12, text: 'Hello' }
  const track = Object.assign(new EventTarget(), {
    id: 'finder-imdb-0',
    kind: 'subtitles',
    mode: 'showing',
    language: 'pt-BR',
    label: 'PT',
    cues: [cue],
  })
  Object.assign(video.textTracks, { 0: track, length: 1 })
  Object.defineProperty(video, 'buffered', {
    value: { length: 1, start: () => 0, end: () => 60 },
  })
  Object.defineProperty(video, 'duration', { value: 120 })
  const connection = Object.getOwnPropertyDescriptor(navigator, 'connection')
  Object.defineProperty(navigator, 'connection', {
    configurable: true,
    value: Object.assign(new EventTarget(), { saveData: true }),
  })
  onTestFinished(() => {
    if (connection) Object.defineProperty(navigator, 'connection', connection)
    else Reflect.deleteProperty(navigator, 'connection')
  })
  await act(async () => {
    video.textTracks.dispatchEvent(new Event('change'))
  })
  expect(playing.sync().state(track.id)).toBe('synced')
  expect(cue.startTime).toBe(7)
  await act(async () =>
    later.resolve(
      Response.json({ subtitles: [{ ...first, url: '/api/legendas/b.vtt' }] }),
    ),
  )
  expect(cue).toMatchObject({ startTime: 7, endTime: 9 })
  expect(align).toHaveBeenCalledTimes(1)
  expect(await playing.changeFile()).toBe('c'.repeat(64))
  expect(cue).toMatchObject({ startTime: 10, endTime: 12 })
})

it('appends later subtitle files without replacing a selected track or duplicating its raw file', async () => {
  const later = Promise.withResolvers<Response>()
  const first = { language: 'pt-BR', match: 'imdb', url: '/api/legendas/a.vtt' }
  const second = {
    ...first,
    url: '/api/legendas/b.vtt',
    raw: '/api/legendas/raw-b.vtt',
    synced: true,
  }
  const playing = await searchedFilm(async (_, _turn, initial) =>
    initial ? Response.json({ subtitles: [first], more: true }) : later.promise,
  )
  const video = await playing.show()
  const selected = video.querySelector('track')
  expect(selected).toBeTruthy()
  expect(playing.searches()).toBe(2)
  await act(async () =>
    later.resolve(
      Response.json({
        subtitles: [
          { ...first, raw: first.url, url: '/api/legendas/aligned.vtt' },
          second,
        ],
      }),
    ),
  )
  const tracks = video.querySelectorAll('track')
  expect(tracks).toHaveLength(2)
  expect(tracks[0]).toBe(selected)
  const id = 'finder-imdb-1'
  expect(tracks[1]?.id).toBe(id)
  expect(playing.sync().subtitle(id)).toEqual(second)
  act(() => playing.sync().undo(id))
  expect(tracks[1]?.getAttribute('src')).toBe(second.raw)

  const reopened = await searchedFilm(async (_, _turn, initial) =>
    Response.json(
      initial
        ? { subtitles: [first], more: true }
        : { subtitles: [first, second] },
    ),
  )
  const again = await reopened.show()
  const track = again.querySelector(`track#${id}`)
  expect(track?.getAttribute('src')).toBe(second.raw)
  expect(reopened.sync().state(id)).toBe('raw')
  act(() => reopened.sync().again(id, 42))
  expect(track?.getAttribute('src')).toBe(second.url + '?desde=42')
})
