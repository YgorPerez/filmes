// @vitest-environment happy-dom
// The names and the covers of the picks of Parecido com (#3759), as the server answers, late or not at all.
import { receiveFailures } from '@filmes/finder/failure-report'
import {
  act,
  cleanup,
  fireEvent,
  render,
  renderHook,
  screen,
  waitFor,
} from '@testing-library/react'
import { useCallback, useState } from 'react'
import {
  afterEach,
  beforeEach,
  expect,
  onTestFinished,
  test,
  vi,
} from 'vite-plus/test'
import type { SeedLoaders } from '#/content/people'
import { useSeedGrid } from './adjust'
import { ChosenFilms, TargetField, type ChosenFilm } from './film-lookup'

const search = vi.hoisted(() => vi.fn<(id: string) => Promise<unknown>>())
vi.mock('#/content/catalog-search', async (original) => ({
  ...(await original<object>()),
  searchFor: search,
}))

beforeEach(() => {
  search.mockReset()
})
afterEach(cleanup)

/** The search by an id, with the Entrada mostrada it found. */
const found = (...films: { id: string; title: string; year: number }[]) => ({
  query: 'tt',
  found: { films, people: [], genres: [], series: [], shows: [] },
})

/** The codes the page reports. */
function reported() {
  const codes: unknown[] = []
  onTestFinished(
    receiveFailures({
      leaves: async () => true,
      send: (failure) => codes.push(failure.code ?? 'error'),
    }),
  )
  return codes
}

function Picks({ id }: { id: string }) {
  const [films, setFilms] = useState<readonly ChosenFilm[]>([{ id }])
  const named = useCallback(
    (id: string, label: string) => setFilms([{ id, label }]),
    [],
  )
  return (
    <ChosenFilms
      name="parecido"
      label="Parecido com"
      empty=""
      films={films}
      onRemove={() => undefined}
      onLabel={named}
    />
  )
}

test('a pick by the id of another release has the name of the title shown', async () => {
  search.mockResolvedValue(
    found({ id: 'tt0088509', title: 'Dragon Ball', year: 1986 }),
  )
  render(<Picks id="tt0280249" />)
  expect(await screen.findByText('Dragon Ball (1986)')).toBeTruthy()
})

test('a name that failed is asked once more by itself', async () => {
  const codes = reported()
  search
    .mockResolvedValueOnce({ query: 'tt', refused: 'indisponivel' })
    .mockResolvedValueOnce(found({ id: 'tt1', title: 'Dark', year: 2017 }))
  render(<Picks id="tt1" />)
  expect(await screen.findByText('Dark (2017)')).toBeTruthy()
  expect(codes).toEqual([])
})

test('a name that failed twice stays counted, and says why it failed', async () => {
  const codes = reported()
  search.mockRejectedValue(new TypeError('Failed to fetch'))
  render(<Picks id="tt1" />)
  await waitFor(() => expect(codes).toEqual(['error']))
  expect(search).toHaveBeenCalledTimes(2)
  expect(screen.getByText('Título escolhido')).toBeTruthy()
})

/** The tiles of the grid with `picked`, and what the covers were asked for. */
function suggested(covers: SeedLoaders['covers']) {
  const asked: string[][] = []
  const loaders: SeedLoaders = {
    grid: async () => ({ tiles: [], maxPicks: 5 }),
    expand: async () => ({ tiles: [] }),
    covers: (request) => {
      asked.push(request.films)
      return covers(request)
    },
  }
  const attendees = ['ana']
  const hook = renderHook(
    ({ picked }: { picked: string[] }) =>
      useSeedGrid({
        attendees,
        chosen: picked.map((id) => ({ id, label: id })),
        take: () => undefined,
        drop: () => undefined,
        loaders,
      }),
    { initialProps: { picked: ['tt1'] } },
  )
  const pick = (...picked: string[]) =>
    act(async () => hook.rerender({ picked }))
  return { asked, pick, posters: () => hook.result.current.tiles }
}

test('a title with no cover is not asked for again', async () => {
  const { asked, pick } = suggested(async ({ films }) =>
    Object.fromEntries(films.map((id) => [id, null])),
  )
  await pick('tt1')
  await pick('tt1', 'tt2')
  expect(asked).toEqual([['tt1'], ['tt2']])
})

test('covers that failed are asked for the next time, and say why they failed', async () => {
  const codes = reported()
  let down = true
  const { asked, pick, posters } = suggested(async ({ films }) => {
    if (down) throw new TypeError('Failed to fetch')
    // The server read tt2 and could not say of tt3.
    return Object.fromEntries(
      films.filter((id) => id !== 'tt3').map((id) => [id, `${id}.jpg`]),
    )
  })
  await pick('tt1')
  expect(codes).toEqual(['error'])
  down = false
  await pick('tt1', 'tt3')
  await pick('tt1', 'tt3', 'tt2')
  expect(asked).toEqual([['tt1'], ['tt1', 'tt3'], ['tt3', 'tt2']])
  expect(posters().map((tile) => tile.poster)).toEqual([
    'tt1.jpg',
    null,
    'tt2.jpg',
  ])
})

test("a Pessoa's target keeps a whole title of another country among its five (#3816)", async () => {
  const film = (n: number, more = {}) => ({
    id: `tt${n}`,
    title: `Alecrim ${n}`,
    originalTitle: null,
    year: 2000,
    kind: 'film',
    exact: false,
    directors: [],
    ...more,
  })
  const films = [1, 2, 3, 4, 5, 6, 7].map((n) => film(n))
  search.mockResolvedValue({
    query: 'alecrim',
    found: {
      films: [
        ...films,
        film(8, { title: 'Maré Baixa', exact: true, otherCountry: true }),
      ],
      people: [],
      genres: [],
      series: [],
      shows: [],
    },
  })
  render(<TargetField name="alvo" label="Alvo" scope="all" />)
  fireEvent.change(screen.getByPlaceholderText('Busque pelo nome'), {
    target: { value: 'alecrim' },
  })
  const options = await screen.findAllByRole('option', undefined, {
    timeout: 10_000,
  })
  expect(options).toHaveLength(5)
  expect(options[0]?.textContent).toContain('Alecrim 1')
  expect(options[4]?.textContent).toContain('Maré Baixa')
})
