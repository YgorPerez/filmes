// @vitest-environment jsdom
// The Grade de sementes (#499, map #455): tiles to pick "like tonight",
// the picks above, 3 similar tiles after each pick, at most 5.
import {
  cleanup,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react'
import { userEvent } from '@testing-library/user-event'
import { useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'
import type { SeedGridFilters } from '@filmes/engine'
import type { ListOptions } from '#/content/list-filter-params'
import type { SeedLoaders } from '#/content/seed-grid'
import type { ChosenFilm } from './film-lookup'
import { SeedGrid, useSeedGrid } from './seed-grid'
import { SEED_GRID, joined } from './request-limits'
import { GRID_TILES, SEED_LISTS, fixtureLoaders } from './seed-grid.fixture'
import { GALLERY } from './gallery-marks'
import { LIST_FILTERS } from './list-filter-groups'

afterEach(cleanup)
/** The fixture's calls, spied. */
const spied = () => {
  const loaders = fixtureLoaders()
  return {
    grid: vi.fn<SeedLoaders['grid']>(loaders.grid),
    covers: vi.fn<SeedLoaders['covers']>(loaders.covers),
    expand: vi.fn<SeedLoaders['expand']>(loaders.expand),
  }
}

function Held({
  attendees = ['bruno'],
  start = [],
  loaders: given,
  kind = 'film',
  lists,
  startFilters,
}: {
  attendees?: string[]
  start?: ChosenFilm[]
  loaders?: SeedLoaders
  kind?: 'film' | 'show'
  lists?: ListOptions
  startFilters?: SeedGridFilters
}) {
  const [chosen, setChosen] = useState<readonly ChosenFilm[]>(start)
  const [mine] = useState(spied)
  const loaders = given ?? mine
  const grid = useSeedGrid({
    attendees,
    chosen,
    take: (film) => setChosen((now) => [...now, film]),
    drop: (id) => setChosen((now) => now.filter((f) => f.id !== id)),
    loaders,
    kind,
    startFilters,
  })
  return (
    <>
      <SeedGrid {...grid} chosen={chosen} lists={lists} />
      <output aria-label="parecido">{chosen.map((f) => f.id).join(',')}</output>
    </>
  )
}

const gridItems = () =>
  within(screen.getByRole('list', { name: SEED_GRID.title })).getAllByRole(
    'listitem',
  )
const tile = (name: string) =>
  screen.getByRole('button', { name: new RegExp(`^${name}`, 'u') })

// SeedGrid:
it('shows the tiles, "novo pra vocês" under the unseen ones', async () => {
  render(<Held attendees={['bruno', 'iara']} />)
  await screen.findByRole('button', { name: /^O Farol de Areia/u })
  expect(gridItems().length).toBe(GRID_TILES.length)
  expect(
    within(tile('Maré Baixa').parentElement as HTMLElement).getByText(
      'Novo pra vocês',
    ),
  ).toBeTruthy()
  expect(
    within(tile('O Farol de Areia').parentElement as HTMLElement).queryByText(
      'Novo pra vocês',
    ),
  ).toBeNull()
})

it('says "novo pra você" to a Presente alone (#966)', async () => {
  render(<Held />)
  await screen.findByRole('button', { name: /^O Farol de Areia/u })
  expect(
    within(tile('Maré Baixa').parentElement as HTMLElement).getByText(
      'Novo pra você',
    ),
  ).toBeTruthy()
})

it('a tap picks the tile, opens 3 after it once, and a second tap lets it go', async () => {
  const loaders = spied()
  const user = userEvent.setup()
  render(<Held loaders={loaders} />)
  await user.click(await screen.findByRole('button', { name: /^O Farol/u }))
  expect(tile('O Farol de Areia').getAttribute('aria-pressed')).toBe('true')
  expect(screen.getByLabelText('parecido').textContent).toBe('tt9000101')
  expect(screen.getByText(SEED_GRID.chosen(1))).toBeTruthy()
  const opened = await screen.findByRole('button', { name: /^Aberto 1/u })
  const items = gridItems()
  const farol = items.findIndex((li) => li.contains(tile('O Farol de Areia')))
  expect(items[farol + 1]?.contains(opened)).toBe(true)
  await user.click(tile('O Farol de Areia'))
  expect(screen.getByLabelText('parecido').textContent).toBe('')
  await user.click(tile('O Farol de Areia'))
  expect(loaders.expand).toHaveBeenCalledTimes(1)
})

it('the remove badge lets a pick go', async () => {
  const user = userEvent.setup()
  render(
    <Held start={[{ id: 'tt9000101', label: 'O Farol de Areia (2012)' }]} />,
  )
  await user.click(
    screen.getByRole('button', {
      name: SEED_GRID.remove('O Farol de Areia (2012)'),
    }),
  )
  expect(screen.getByLabelText('parecido').textContent).toBe('')
})

it('at 5 picks the rest dim and the sentence says why', async () => {
  const start = ['1', '2', '3', '4', '5'].map((n) => ({
    id: `tt100000${n}`,
    label: `Filme ${n}`,
  }))
  const user = userEvent.setup()
  render(<Held start={start} />)
  expect(screen.getByText(SEED_GRID.full(5))).toBeTruthy()
  const farol = await screen.findByRole('button', { name: /^O Farol/u })
  expect(farol.getAttribute('aria-disabled')).toBe('true')
  await user.click(farol)
  expect(screen.getByLabelText('parecido').textContent).not.toContain(
    'tt9000101',
  )
})

it('a film the search took is the first tile', async () => {
  render(<Held start={[{ id: 'tt9009999', label: 'Achado (1999)' }]} />)
  await screen.findByRole('button', { name: /^O Farol/u })
  const [first] = gridItems()
  expect(first?.textContent).toContain('Achado (1999)')
})

it('asks for the Presentes before it loads, and loads again when they change', async () => {
  const loaders = spied()
  const { rerender } = render(<Held attendees={[]} loaders={loaders} />)
  expect(screen.getByText(SEED_GRID.noAttendees)).toBeTruthy()
  expect(loaders.grid).not.toHaveBeenCalled()
  rerender(<Held attendees={['bruno', 'iara']} loaders={loaders} />)
  await waitFor(() =>
    expect(loaders.grid).toHaveBeenCalledWith({
      attendees: ['bruno', 'iara'],
      picked: [],
    }),
  )
})

it('with Séries de TV, asks for shows, loads again and says séries (#531)', async () => {
  const loaders = spied()
  const { rerender } = render(<Held loaders={loaders} />)
  await screen.findByRole('heading', { name: SEED_GRID.title })
  rerender(<Held loaders={loaders} kind="show" />)
  await waitFor(() =>
    expect(loaders.grid).toHaveBeenLastCalledWith({
      attendees: ['bruno'],
      picked: [],
      kind: 'show',
    }),
  )
  expect(
    await screen.findByRole('heading', { name: SEED_GRID.showTitle }),
  ).toBeTruthy()
  await userEvent.click(
    await screen.findByRole('button', { name: /^Vila Serena/u }),
  )
  await waitFor(() =>
    expect(loaders.expand).toHaveBeenCalledWith(
      expect.objectContaining({ kind: 'show' }),
    ),
  )
})

it('stays out when the server refuses', async () => {
  const loaders = {
    grid: vi.fn<SeedLoaders['grid']>(async () => ({ refused: true })),
    covers: vi.fn<SeedLoaders['covers']>(),
    expand: vi.fn<SeedLoaders['expand']>(),
  }
  render(<Held loaders={loaders} />)
  await waitFor(() => expect(loaders.grid).toHaveBeenCalled())
  expect(screen.queryByRole('heading', { name: SEED_GRID.title })).toBeNull()
})

it('loads at once, then the covers apart, a few per call (#1507)', async () => {
  const loaders = spied()
  render(<Held loaders={loaders} />)
  expect(loaders.grid).toHaveBeenCalledTimes(1)
  const farol = await screen.findByRole('button', {
    name: /^O Farol de Areia/u,
  })
  // The title first, then the cover in its place.
  await waitFor(() => expect(farol.querySelector('img')).not.toBeNull())
  // 12 tiles, 6 covers per call.
  expect(loaders.covers).toHaveBeenCalledTimes(2)
  expect(loaders.covers.mock.calls[0]?.[0].films).toHaveLength(6)
})

it('keeps each Presentes’ grid and covers: back to them, no new call (#1507)', async () => {
  const loaders = spied()
  const { rerender, unmount } = render(<Held loaders={loaders} />)
  await screen.findByRole('button', { name: /^O Farol de Areia/u })
  rerender(<Held attendees={['bruno', 'iara']} loaders={loaders} />)
  await waitFor(() => expect(loaders.grid).toHaveBeenCalledTimes(2))
  rerender(<Held loaders={loaders} />)
  expect(
    screen.getByRole('button', { name: /^O Farol de Areia/u }),
  ).toBeTruthy()
  unmount()
  render(<Held loaders={loaders} />)
  // The step drawn again: the grid and its covers at once.
  expect(
    screen
      .getByRole('button', { name: /^O Farol de Areia/u })
      .querySelector('img'),
  ).not.toBeNull()
  expect(loaders.grid).toHaveBeenCalledTimes(2)
  expect(loaders.covers).toHaveBeenCalledTimes(2)
})

it('asks again for a grid the server refused', async () => {
  const loaders = {
    ...spied(),
    grid: vi.fn<SeedLoaders['grid']>(async () => ({ refused: true })),
  }
  const { unmount } = render(<Held loaders={loaders} />)
  await waitFor(() => expect(loaders.grid).toHaveBeenCalledTimes(1))
  unmount()
  render(<Held loaders={loaders} />)
  await waitFor(() => expect(loaders.grid).toHaveBeenCalledTimes(2))
})

describe('joined', () => {
  it('joins with commas and "e"', () => {
    expect(joined([])).toBe('')
    expect(joined(['A'])).toBe('A')
    expect(joined(['A', 'B', 'C'])).toBe('A, B e C')
  })
})

describe('the filter row (#1582)', () => {
  it('opens on Já vi, and each filter asks for a narrower grid', async () => {
    const loaders = spied()
    render(
      <Held
        loaders={loaders}
        lists={SEED_LISTS}
        startFilters={{ seen: 'seen' }}
      />,
    )
    await waitFor(() =>
      expect(loaders.grid).toHaveBeenLastCalledWith({
        attendees: ['bruno'],
        picked: [],
        filters: { seen: 'seen' },
      }),
    )
    const seen = screen.getByRole('group', { name: SEED_GRID.seenLabel })
    expect(
      within(seen).getByRole('link', { name: GALLERY.seenYes }),
    ).toHaveProperty('ariaCurrent', 'true')
    // The fixture grid answers Já vi with the films they have seen only.
    await screen.findByRole('button', { name: /^O Farol de Areia/u })
    expect(screen.queryByRole('button', { name: /^Maré Baixa/u })).toBeNull()

    await userEvent.click(screen.getByText(GALLERY.genre))
    await userEvent.click(screen.getByRole('link', { name: 'Drama' }))
    await waitFor(() =>
      expect(loaders.grid).toHaveBeenLastCalledWith({
        attendees: ['bruno'],
        picked: [],
        filters: { seen: 'seen', genres: ['Drama'] },
      }),
    )

    await userEvent.click(screen.getByText(GALLERY.decade))
    await userEvent.click(
      screen.getByRole('link', { name: LIST_FILTERS.decadeOf(1990) }),
    )
    await waitFor(() =>
      expect(loaders.grid).toHaveBeenLastCalledWith({
        attendees: ['bruno'],
        picked: [],
        filters: { seen: 'seen', genres: ['Drama'], decades: [1990] },
      }),
    )

    await userEvent.click(
      within(seen).getByRole('link', { name: GALLERY.seenNo }),
    )
    await waitFor(() =>
      expect(loaders.grid).toHaveBeenLastCalledWith({
        attendees: ['bruno'],
        picked: [],
        filters: { seen: 'unseen', genres: ['Drama'], decades: [1990] },
      }),
    )
  })
})

describe('the filter row (#1582), second part', () => {
  it('a pick still goes to Parecido and opens 3 after it with a filter on', async () => {
    render(<Held lists={SEED_LISTS} startFilters={{ seen: 'seen' }} />)
    await userEvent.click(
      await screen.findByRole('button', { name: /^O Farol de Areia/u }),
    )
    expect(screen.getByLabelText('parecido').textContent).toBe('tt9000101')
    // The similar films the pick opens are unseen: Já vi does not hide
    // them, they are what the Parecido is for.
    const opened = await screen.findByRole('button', { name: /^Aberto 1/u })
    const items = gridItems()
    const farol = items.findIndex((li) => li.contains(tile('O Farol de Areia')))
    expect(items[farol + 1]?.contains(opened)).toBe(true)
  })

  it('opens on Tanto faz when nobody in Quem has seen a film; Já vi then says so', async () => {
    const fixture = spied()
    const loaders = {
      ...fixture,
      grid: vi.fn<SeedLoaders['grid']>(async (request) =>
        request.filters?.seen === 'seen'
          ? { tiles: [], maxPicks: 5 }
          : fixture.grid(request),
      ),
    }
    render(
      <Held
        loaders={loaders}
        lists={SEED_LISTS}
        startFilters={{ seen: 'seen' }}
      />,
    )
    await screen.findByRole('button', { name: /^O Farol de Areia/u })
    expect(loaders.grid).toHaveBeenLastCalledWith({
      attendees: ['bruno'],
      picked: [],
    })
    const seen = screen.getByRole('group', { name: SEED_GRID.seenLabel })
    expect(
      within(seen).getByRole('link', { name: SEED_GRID.seenAny }),
    ).toHaveProperty('ariaCurrent', 'true')
    expect(screen.queryByText(SEED_GRID.empty(true))).toBeNull()

    await userEvent.click(
      within(seen).getByRole('link', { name: GALLERY.seenYes }),
    )
    expect(await screen.findByText(SEED_GRID.empty(true))).toBeTruthy()
    expect(
      within(seen).getByRole('link', { name: GALLERY.seenYes }),
    ).toHaveProperty('ariaCurrent', 'true')
  })
})

describe('the filter row (#1582), third part', () => {
  it('says so when no film passes', async () => {
    const loaders = {
      ...spied(),
      grid: vi.fn<SeedLoaders['grid']>(async () => ({
        tiles: [],
        maxPicks: 5,
      })),
    }
    render(<Held loaders={loaders} lists={SEED_LISTS} />)
    expect(await screen.findByText(SEED_GRID.empty(false))).toBeTruthy()
  })

  it('has no row without the list options', async () => {
    render(<Held />)
    await screen.findByRole('button', { name: /^O Farol de Areia/u })
    expect(screen.queryByRole('group', { name: SEED_GRID.filters })).toBeNull()
  })
})

describe('the row on one line (#1646)', () => {
  it('says over the tiles what Já vi shows, and the closed chip names the genre', async () => {
    render(<Held lists={SEED_LISTS} startFilters={{ seen: 'seen' }} />)
    const tile = await screen.findByRole('button', {
      name: /^O Farol de Areia/u,
    })
    const hint = screen.getByText(SEED_GRID.seenHint.seen)
    expect(
      hint.compareDocumentPosition(tile) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy()

    await userEvent.click(screen.getByText(GALLERY.genre))
    await userEvent.click(screen.getByRole('link', { name: 'Drama' }))
    const chips = () =>
      [...document.querySelectorAll('summary')].map((s) => s.textContent)
    await waitFor(() => expect(chips()).toEqual(['Drama', GALLERY.decade]))

    const seen = screen.getByRole('group', { name: SEED_GRID.seenLabel })
    await userEvent.click(
      within(seen).getByRole('link', { name: GALLERY.seenNo }),
    )
    expect(await screen.findByText(SEED_GRID.seenHint.unseen)).toBeTruthy()
  })
})
