// @vitest-environment happy-dom
// What the page of a Série de TV asks the server for its Episódios' pictures and synopses (#3486): once for each
// Temporada she opens, and the next one only as she reaches for the selector. The answers are the test's.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react'
import type { FilmPage } from '@filmes/engine'
import { receiveFailures } from '@filmes/finder/failure-report'
import {
  afterEach,
  beforeEach,
  expect,
  onTestFinished,
  test,
  vi,
} from 'vite-plus/test'
import type { readSeason } from '#/content/season-previews'
import { ShowSeasons } from './film-seasons'
import { SHOW_PAGE } from './screens/title-samples.fixture'
import { useShowControls } from './show-controls'

type Asked = { data: { show: string; season: number } }
type Read = Awaited<ReturnType<typeof readSeason>>

const read = vi.hoisted(() => vi.fn<(asked: Asked) => Promise<Read>>())
vi.mock('#/content/season-previews', async (original) => ({
  ...(await original<object>()),
  readSeason: read,
}))

/** Temporadas 1 to 3, two Episódios each. */
const seasons = [1, 2, 3].map((number) => ({
  number,
  episodes: [1, 2].map((n) => ({
    ...SHOW_PAGE.seasons[0]!.episodes[0]!,
    episode: `tt90600${number}${n}`,
    title: `Título ${number}.${n}`,
    code: `T${number}E${n}`,
  })),
}))
/** She starts at the first. */
const pageAt = (next = 'T1E1') =>
  ({
    ...SHOW_PAGE,
    seasons,
    viewer: {
      ...SHOW_PAGE.viewer,
      episodePlayback: undefined,
      progress: {
        last: null,
        watched: [],
        next: seasons.flatMap((s) => s.episodes).find((e) => e.code === next),
      },
    },
  }) as unknown as FilmPage

const answer = (season: number, sourceFailed = false) =>
  ({
    episodes: seasons[season - 1]!.episodes.map((e) => ({
      ...e,
      season,
      number: Number(e.code.at(-1)),
      runtime: null,
      today: '2026-11-20',
      airDate: e.code === 'T1E1' ? '2026-11-21' : undefined,
      year: 2026,
      synopsis: `Sinopse de ${e.code}`,
    })),
    sourceFailed,
  }) as unknown as Read

beforeEach(() => {
  read.mockReset()
  read.mockImplementation(async ({ data }) => answer(data.season))
})
afterEach(cleanup)

function Seasons({ page, season }: { page: FilmPage; season?: number }) {
  const show = useShowControls([], () => undefined)
  return <ShowSeasons show={show} page={page} season={season} />
}

/** The page open, in a browser whose reads `client` keeps. */
async function open(
  page = pageAt(),
  client = new QueryClient(QUERIES),
  season?: number,
) {
  let view: ReturnType<typeof render>
  await act(async () => {
    view = render(
      <QueryClientProvider client={client}>
        <Seasons page={page} season={season} />
      </QueryClientProvider>,
    )
  })
  return { client, leave: () => view.unmount() }
}
// As the app's (`router.tsx`).
const QUERIES = { defaultOptions: { queries: { retry: false } } }

const asked = () => read.mock.calls.map(([{ data }]) => data.season)
/** How many times she asked for the first Temporada. */
const firsts = () => asked().filter((season) => season === 1).length
const synopsis = (code: string) => screen.queryByText(`Sinopse de ${code}`)
/** The synopsis, once it comes. */
const comes = (code: string) => screen.findByText(`Sinopse de ${code}`)
const heading = (words: RegExp) =>
  screen.queryByRole('heading', { name: words })
const selector = () => screen.getByRole('button', { name: /^Escolher tempor/ })
const choose = async (season: number) => {
  await act(async () => selector().click())
  // The sheet comes with its first opening.
  await act(() => vi.dynamicImportSettled())
  const row = await screen.findByRole('button', { name: `Temporada ${season}` })
  await act(async () => row.click())
}

test('only future cards warn, with a single heading after the premiere today', async () => {
  const page = pageAt()
  const episodes = seasons
    .flatMap((s) => s.episodes)
    .slice(0, 4)
    .map((item, at) => ({
      ...item,
      today: '2026-11-20',
      airDate: at === 1 ? '2026-11-20' : '2026-11-21',
    }))
  await open({ ...page, viewer: null, seasons: [{ number: 1, episodes }] })
  const cards = screen.getAllByRole('listitem')
  expect(
    cards.map((card) =>
      card.textContent?.includes('Pode ainda não estar disponível'),
    ),
  ).toEqual([true, false, true, true])
  expect(heading(/Ainda não estrearam/)?.closest('li')).toBe(cards[2])
})

test('a Temporada she comes back to is there at once, and nothing is asked again', async () => {
  const { client, leave } = await open()
  expect(asked()).toEqual([1])
  await comes('T1E1')
  expect(screen.getByText(/Estreia amanhã · 21 nov/)).toBeTruthy()
  expect(screen.getByText(/Data a confirmar · 2026/)).toBeTruthy()
  expect(screen.getByText('Pode ainda não estar disponível')).toBeTruthy()
  expect(heading(/Ainda não estrearam/)).toBeNull()
  await choose(3)
  await comes('T3E1')
  read.mockClear()
  await choose(1)
  expect(synopsis('T1E1')).not.toBeNull()

  // The page too, also after an action of hers, which none of this is about.
  leave()
  await client.invalidateQueries({ refetchType: 'none' })
  await open(pageAt(), client)
  expect(synopsis('T1E1')).not.toBeNull()
  expect(asked()).toEqual([])
})

test('sent to a Temporada (#4085), she finds it open, and may go to another', async () => {
  await open(pageAt('T1E1'), undefined, 3)
  expect(selector().textContent).toContain('Temporada 3')
  await comes('T3E1')
  expect(asked()).toEqual([3])
  expect(screen.queryByText(/^Ainda não temos/)).toBeNull()
  await choose(1)
  await comes('T1E1')
  expect(selector().textContent).toContain('Temporada 1')
})

test('sent to one with no Episódio yet, the page says so and asks for nothing', async () => {
  await open(pageAt('T1E1'), undefined, 4)
  expect(selector().textContent).toContain('Temporada 4')
  expect(
    screen.queryByText('Ainda não temos os episódios da Temporada 4.'),
  ).not.toBeNull()
  expect(asked()).toEqual([])
  await choose(2)
  await comes('T2E1')
  expect(screen.queryByText(/^Ainda não temos/)).toBeNull()
})

test('while she browses another Temporada, her next Episódio keeps the title it had', async () => {
  read.mockImplementation(async ({ data }) => {
    const said = answer(data.season)!
    return {
      ...said,
      episodes: said.episodes.map((e) => ({
        ...e,
        title: `${e.code} em português`,
      })),
    }
  })
  await open(pageAt('T2E1'))
  const place = 'A seguir: T2E1 · T2E1 em português'
  await screen.findByText(place)
  await choose(1)
  expect(screen.queryByText(place)).not.toBeNull()
})

test.each([
  ['hovers', () => fireEvent.pointerEnter(selector())],
  [
    'touches',
    () => fireEvent.pointerEnter(selector(), { pointerType: 'touch' }),
  ],
  ['focuses', () => act(() => selector().focus())],
])('the next Temporada is read once she %s the selector', async (_, reach) => {
  await open()
  await comes('T1E1')
  expect(asked()).toEqual([1])
  reach()
  reach()
  await act(async () => {})
  expect(asked()).toEqual([1, 2])
  expect(synopsis('T2E1')).toBeNull()
  await choose(2)
  expect(synopsis('T2E1')).not.toBeNull()
  // Choosing it is no wish for the one after.
  expect(asked()).toEqual([1, 2])
})

test('nothing comes after the last Temporada', async () => {
  await open(pageAt('T3E1'))
  await comes('T3E1')
  fireEvent.pointerEnter(selector())
  expect(asked()).toEqual([3])
})

test('a visitor asks for nothing, whatever she does', async () => {
  await open({ ...pageAt(), viewer: null })
  fireEvent.pointerEnter(selector())
  await choose(2)
  expect(heading(/T2E1 · Título 2\.1/)).not.toBeNull()
  expect(read).not.toHaveBeenCalled()
})

/** What the page reports, until the test ends. */
function reports() {
  const send = vi.fn<(failure: object) => void>()
  onTestFinished(receiveFailures({ leaves: async () => true, send }))
  return () => send.mock.calls.map(([failure]) => failure)
}

const LOST = new TypeError('Failed to fetch')
const LATE = Object.assign(new Error('Page timed out'), { code: 'timeout' })
test.each([
  ['got no answer', LOST, { operation: 'page', error: LOST }],
  ['took too long', LATE, { operation: 'page', code: 'network_timeout' }],
])(
  'a read that %s leaves the titles, says why and is tried again later',
  async (_, error, said) => {
    const told = reports()
    read.mockRejectedValueOnce(error)
    await open()
    await waitFor(() => expect(told()).toEqual([said]))
    expect(heading(/T1E1 · Título 1\.1/)).not.toBeNull()
    await choose(2)
    await choose(1)
    await comes('T1E1')
    expect(firsts()).toBe(2)
    expect(told()).toHaveLength(1)
  },
)

test('what the server could not read stays in its log, and is asked again later', async () => {
  const told = reports()
  read.mockResolvedValueOnce(null)
  await open()
  await choose(2)
  await comes('T2E1')
  expect(heading(/T1E1/)).toBeNull()
  await choose(1)
  await comes('T1E1')
  expect(told()).toEqual([])
})

test('with TMDB failing at a part, what came stays, and she asks again as she returns', async () => {
  read.mockResolvedValueOnce(answer(1, true))
  await open()
  await comes('T1E1')
  await choose(2)
  await comes('T2E1')
  await choose(1)
  expect(synopsis('T1E1')).not.toBeNull()
  expect(firsts()).toBe(2)
  await choose(2)
  await choose(1)
  expect(firsts()).toBe(2)
})
