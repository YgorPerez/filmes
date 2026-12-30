// @vitest-environment happy-dom
// `/transmitir` (#4030): the title the app opened in Chrome, against a Cast
// with one Chromecast and no Google. What the Chromecast plays is in
// `cast-link.test.ts` and `e2e/cast-receiver.e2e.ts`.
import {
  act,
  cleanup,
  fireEvent,
  screen,
  waitFor,
  within,
} from '@testing-library/react'
import type { FilmPage } from '@filmes/engine'
import type { TvTitle } from '@filmes/finder/live'
import {
  afterEach,
  beforeAll,
  beforeEach,
  expect,
  it,
  vi,
} from 'vite-plus/test'
import { fakeCast } from '../../test/fake-cast'
import { showScreen } from '../../test/show-screen'
import { SLOW_LAST_FILE } from '../../test/slow-last-file'
import { FILM_PAGE, playable, SHOW_PAGE } from './screens/title-samples.fixture'

vi.mock('#/content/season-previews', async (original) => ({
  ...(await original<object>()),
  readRemoteTitle: async () => null,
}))

beforeAll(() =>
  Promise.all([
    import('./cast-page'),
    import('./tv-remote'),
    import('./ds/modal-dialog'),
    import('./ds/overlay-parts'),
  ]),
)

type Asked = { url: string; body: Record<string, unknown> }
let asked: Asked[]
let cast: ReturnType<typeof fakeCast>
let sent: number
beforeEach(() => {
  vi.resetModules()
  asked = []
  sent = 0
  cast = fakeCast()
  vi.stubGlobal('chrome', {})
  vi.stubGlobal('cast', {
    framework: { CastContext: { getInstance: () => cast.context } },
  })
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    if (typeof init?.body === 'string')
      asked.push({ url, body: JSON.parse(init.body) as Asked['body'] })
    return Response.json({ code: 'one-use' })
  })
  // Google's script, which is never fetched here.
  vi.spyOn(document.head, 'append').mockImplementation(() => undefined)
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

const FILM = { film: FILM_PAGE.id, position: 50_000 }
/** The page open, and what Google's script says: whether this browser casts. */
async function opened(
  page: FilmPage = playable(FILM_PAGE),
  title: TvTitle = FILM,
  casts = true,
) {
  const { CastPage } = await import('./cast-page')
  await showScreen(
    '/transmitir',
    <CastPage
      page={page}
      title={title}
      person="bruno"
      receiver="0A1B2C3D"
      sent={() => void sent++}
    />,
  )
  await act(async () => {
    const said: unknown = Reflect.get(globalThis, '__onGCastApiAvailable')
    if (typeof said === 'function') Reflect.apply(said, undefined, [casts])
  })
}
const button = () =>
  screen.findByRole<HTMLButtonElement>('button', { name: 'Transmitir' })
const press = async () => {
  const it = await button()
  await act(async () => fireEvent.click(it))
}
const accepts = () =>
  act(async () => {
    cast.says({ type: 'idle' })
    cast.says({ type: 'title', answer: 'opening' })
  })

it('one tap casts the title from its point, and the page is then the remote', async () => {
  await opened()
  await screen.findByRole('heading', { name: FILM_PAGE.title })
  await press()
  await act(async () => cast.says({ type: 'idle' }))
  await waitFor(() =>
    expect(cast.last('title')).toMatchObject({
      film: FILM_PAGE.id,
      position: 50_000,
      code: 'one-use',
      named: { title: FILM_PAGE.title },
    }),
  )
  expect(asked.at(-1)?.body).toEqual({
    household: 'casa-do-bruno',
    film: FILM_PAGE.id,
    early: { position: 50_000 },
  })
  expect(sent).toBe(0)
  await accepts()
  await screen.findByRole('button', { name: 'Sair do controle' })
  expect(sent).toBe(1)
  expect(screen.queryByRole('button', { name: 'Transmitir' })).toBeNull()

  // The session ends, whoever ended it: it can be cast again.
  await act(async () => cast.end())
  await screen.findByText('A transmissão terminou.')
  await button()
})

it('controls one session from the Android Chrome handoff (#5576)', async () => {
  await opened()
  await press()
  await accepts()
  const report = {
    ...FILM,
    type: 'state',
    duration: 900_000,
    generation: 1,
  }
  const tap = async (name: string) => {
    const control = await screen.findByRole('button', { name })
    await act(async () => fireEvent.click(control))
  }
  const state = (sample: number, playing: boolean) =>
    act(async () => cast.says({ ...report, sample, playing }))

  await state(1, true)
  await tap('Pausar')
  expect(cast.last('pause')).toMatchObject({ sample: 1 })
  await state(2, false)
  await tap('Reproduzir')
  expect(cast.last('play')).toMatchObject({ sample: 2 })
  await state(3, true)
  await tap('Avançar 10 s')
  expect(cast.last('seek')).toMatchObject({ sample: 3, position: 60_000 })
  await tap('Sair do controle')
  expect(cast.device.stopped).toBe(true)
  expect(asked.at(-1)?.body).toEqual({ end: 'one-use' })
  expect(sent).toBe(1)
})

it('keeps transport controls without Legenda for older receivers and empty lists', async () => {
  await opened()
  await press()
  await accepts()
  await screen.findByRole('button', { name: 'Sair do controle' })
  const report = {
    ...FILM,
    type: 'state',
    playing: true,
    duration: 900_000,
    generation: 1,
    sample: 1,
  }
  await act(async () => cast.says(report))
  await screen.findByRole('button', { name: 'Pausar' })
  expect(screen.queryByRole('button', { name: 'Legenda' })).toBeNull()
  await act(async () => cast.says({ ...report, sample: 2, subtitles: [] }))
  expect(screen.queryByRole('button', { name: 'Legenda' })).toBeNull()
  await act(async () =>
    cast.says({ ...report, sample: 3, subtitles: [1], selectedSubtitles: 1 }),
  )
  fireEvent.click(await screen.findByRole('button', { name: 'Legenda' }))
  await screen.findByRole('button', { name: 'Desligada' })
  expect(
    screen.queryByRole('button', { name: 'Aumentar a legenda' }),
  ).toBeNull()
})

it.each(['Inglês', 'Cancelar'])(
  'draws the question of the receiver after a last file that was only slow, and sends "%s"',
  async (answer) => {
    await opened()
    await press()
    await accepts()
    // As the receiver reports it (`tv-page/cast.test.ts`).
    const choices = [
      ...SLOW_LAST_FILE.asks.languages.map(({ label }) => label),
      'Cancelar',
    ]
    await act(async () =>
      cast.says({ type: 'idle', loading: { ...FILM, choices } }),
    )
    for (const name of choices) await screen.findByRole('button', { name })
    expect(cast.last('choose')).toBeUndefined()
    await act(async () =>
      fireEvent.click(screen.getByRole('button', { name: answer })),
    )
    expect(cast.last('choose')).toMatchObject({ value: answer })
    const state = { ...FILM, type: 'state', playing: true, duration: 900_000 }
    await act(async () =>
      cast.says(
        answer === 'Cancelar'
          ? { type: 'idle' }
          : { ...state, generation: 1, sample: 1 },
      ),
    )
    if (answer !== 'Cancelar')
      await screen.findByRole('button', { name: 'Pausar' })
    for (const name of choices)
      expect(screen.queryByRole('button', { name })).toBeNull()
  },
)

// The frames are the ones of `tv-page/cast.test.ts`, "the sender hears the
// pick, and then the film as it was".
it.each([
  ['playing', true],
  ['paused', false],
])(
  'holds the film, %s, while a picked quality is tried, and once it is back after it failed',
  async (_, playing) => {
    await opened()
    await press()
    await accepts()
    const film = {
      ...FILM,
      type: 'state',
      playing,
      buffering: false,
      position: 147_000,
      duration: 900_000,
      generation: 1,
      quality: 1080,
      qualities: [1080, 720],
      qualityProofs: ['played', 'announced'],
      source: 1,
      sources: [1, 2],
      audio: [1, 2],
      audioNames: ['Inglês', 'Alemão'],
      selectedAudio: 2,
      subtitles: [1],
      subtitleNames: ['Português (Brasil)'],
      selectedSubtitles: 0,
    }
    let sample = 1
    const says = (more: object) =>
      act(async () => cast.says({ ...film, sample: sample++, ...more }))
    /** What the list of `button` marks. */
    async function marked(button: string) {
      fireEvent.click(screen.getByRole('button', { name: button }))
      const list = within(await screen.findByRole('dialog'))
      const on = list
        .getAllByRole('button')
        .filter((each) =>
          ['aria-selected', 'aria-pressed'].some(
            (name) => each.getAttribute(name) === 'true',
          ),
        )
        .map((each) => each.textContent)
      fireEvent.click(list.getByRole('button', { name: 'Fechar' }))
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
      return on
    }
    /** All that it says of the film, and what is still loading. */
    const said = async () => ({
      quality: await marked('Qualidade'),
      voice: await marked('Voz'),
      subtitle: await marked('Legenda'),
      place: screen.queryAllByText(/2:27/).length > 0,
      plays: screen.queryByRole('button', { name: 'Pausar' }) !== null,
      stopped: screen.queryByRole('button', { name: 'Reproduzir' }) !== null,
      loading: [
        ...document.querySelectorAll(
          '[aria-busy=true],[role=progressbar],button[disabled],button[aria-disabled=true]',
        ),
      ].map((each) => each.outerHTML),
    })
    const whole = {
      quality: [expect.stringMatching(/^1080p/)],
      voice: ['Alemão'],
      subtitle: ['Desligada'],
      place: true,
      plays: playing,
      stopped: !playing,
      loading: [],
    }
    await says({})
    await screen.findByRole('button', { name: 'Qualidade' })
    expect(await said()).toEqual(whole)

    const changing = 'Mudando para a qualidade 720p…'
    await says({ pick: changing })
    screen.getByText(changing)
    expect(await said()).toEqual(whole)

    const failed = 'A qualidade 720p não abriu. Continua na Fonte 1.'
    await says({ pick: failed })
    screen.getByText(failed)
    expect(screen.queryByText(changing)).toBeNull()
    expect(await said()).toEqual(whole)
  },
)

it('an episode goes with its series and its code', async () => {
  const page = { ...playable(SHOW_PAGE), secondTitle: 'Kaze no Mura' }
  const episode = page.seasons[0]!.episodes[1]!
  await opened(page, {
    film: page.id,
    episodeId: episode.episode!,
    season: episode.season!,
    episode: episode.number!,
    position: 0,
  })
  await screen.findByRole('heading', { name: page.title + ' · Kaze no Mura' })
  await screen.findByText(new RegExp(`^${episode.code}`))
  await press()
  await act(async () => cast.says({ type: 'idle' }))
  await waitFor(() =>
    expect(cast.last('title')).toMatchObject({
      film: page.id,
      episodeId: episode.episode,
      named: { title: page.title + ' · Kaze no Mura', code: episode.code },
    }),
  )
})

it('no Chromecast in reach leaves the button off and says what to check', async () => {
  cast.device.there = false
  await opened()
  expect((await button()).disabled).toBe(true)
  await screen.findByText(/^Nenhum Chromecast apareceu ainda/)
  act(() => cast.there(true))
  expect((await button()).disabled).toBe(false)
  expect(screen.queryByText(/^Nenhum Chromecast/)).toBeNull()
})

it.each([
  ['a browser that is not Chrome', () => vi.stubGlobal('chrome', undefined)],
  ['a Chrome that cannot cast', () => undefined],
])('%s is told in plain words', async (_, prepare) => {
  prepare()
  await opened(undefined, undefined, false)
  await screen.findByText(/^Este navegador não transmite para o Chromecast/)
  expect(screen.queryByRole('button', { name: 'Transmitir' })).toBeNull()
})

it('closing the choice of device changes nothing, and a failure says why', async () => {
  await opened()
  cast.device.refuses = 'cancel'
  await press()
  expect(screen.queryByRole('dialog')).toBeNull()
  cast.device.refuses = 'session_error'
  await press()
  const refused = await screen.findByRole('dialog', {
    name: /^Não foi possível conectar ao Chromecast/,
  })
  await act(async () =>
    fireEvent.click(within(refused).getByRole('button', { name: 'Fechar' })),
  )
  cast.device.refuses = undefined
  await press()
  await accepts()
  await screen.findByRole('button', { name: 'Sair do controle' })
})

it('asks for the Termos de reprodução first, and the next tap casts', async () => {
  const page = playable(FILM_PAGE)
  await opened({ ...page, viewer: { ...page.viewer!, playbackTerms: true } })
  await press()
  const terms = await screen.findByRole('dialog', { name: 'Antes de assistir' })
  expect(cast.context.getCurrentSession()).toBeNull()
  await act(async () =>
    fireEvent.click(within(terms).getByRole('button', { name: 'Aceito' })),
  )
  await press()
  expect(cast.context.getCurrentSession()).not.toBeNull()
})

it('a title that plays in no Casa of hers has no button', async () => {
  await opened(FILM_PAGE)
  await screen.findByText(/^Nenhuma Casa sua toca este título/)
  expect(screen.queryByRole('button', { name: 'Transmitir' })).toBeNull()
})

it('opened again after it cast, the page goes back to the remote', async () => {
  await opened(undefined, { film: FILM_PAGE.id })
  await button()
  await act(async () => cast.resume())
  await screen.findByRole('button', { name: 'Sair do controle' })
  // It took the session there was, and sent nothing over what plays.
  expect(cast.last('hello')).toBeDefined()
  expect(cast.last('title')).toBeUndefined()
})
