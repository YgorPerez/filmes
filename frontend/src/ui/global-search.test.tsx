// @vitest-environment jsdom
// The search box of the top bar (#476): a GET form to `/buscar` before the
// JavaScript; with it, a combobox whose list offers the films and people
// of the Catálogo as the Dono types, walked with the arrows. Focused and
// empty, it offers the last searches and opened films (#659), kept in the
// browser only.
import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { renderToString } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'
import type { SearchAnswer } from '#/platform/catalog-search'
import { GlobalSearch } from './global-search'
import { SEARCH } from './search.copy'

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  localStorage.clear()
})

const FOUND: SearchAnswer = {
  query: 'fron',
  found: {
    query: 'fron',
    films: [
      {
        id: 'tt9000401',
        title: 'Frontier',
        year: 2008,
        votes: 40000,
        rating: 7.2,
        directors: ['Rui Tavares'],
        brTitle: 'Fronteira',
        originalTitle: 'Frontier',
        exact: false,
      },
    ],
    people: [
      {
        id: 'Q9000006',
        label: 'Lia Fronteira',
        links: ['director', 'cast'],
        filmCount: 2,
        knownFor: [],
        exact: false,
      },
    ],
    genres: [],
    series: [],
    shows: [],
  },
}

const show = () => {
  const go = vi.fn<(href: string) => void>()
  const search = (query: string) =>
    Promise.resolve<SearchAnswer>({ ...FOUND, query })
  render(<GlobalSearch go={go} search={search} />)
  return { go, user: userEvent.setup() }
}

const box = () => screen.getByRole('combobox', { name: SEARCH.label })

// GlobalSearch:
it('is a GET form to /buscar before the JavaScript', () => {
  const html = renderToString(<GlobalSearch />)
  expect(html).toContain('action="/buscar"')
  expect(html).toContain('name="q"')
})

it('offers the films and the people of what the Dono types', async () => {
  const { user } = show()
  await user.type(box(), 'fron')

  const list = await screen.findByRole('listbox')
  expect(box().getAttribute('aria-expanded')).toBe('true')
  const options = within(list).getAllByRole('option')
  expect(options.map((option) => option.textContent)).toEqual([
    expect.stringContaining('Fronteira'),
    expect.stringContaining('Lia Fronteira'),
    SEARCH.all('fron'),
  ])
})

it('offers the Séries de TV, the one the query names first (#1042)', async () => {
  const go = vi.fn<(href: string) => void>()
  const search = (query: string) =>
    Promise.resolve<SearchAnswer>({
      query,
      found: {
        ...FOUND.found,
        query,
        shows: [
          {
            id: 'tt9050701',
            title: 'Vila Serena',
            year: 2019,
            endYear: 2022,
            seasons: 3,
            votes: 52000,
            rating: 8.4,
            exact: true,
          },
        ],
      },
    })
  render(<GlobalSearch go={go} search={search} />)
  const user = userEvent.setup()
  await user.type(box(), 'vila serena')

  const list = await screen.findByRole('listbox')
  const options = within(list).getAllByRole('option')
  expect(options[0]?.textContent).toContain('Vila Serena')
  expect(options[0]?.textContent).toContain('3 temporadas')
  expect(options[1]?.textContent).toContain('Fronteira')
  await user.click(options[0]!)
  expect(go).toHaveBeenCalledWith('/serie/tt9050701')
})

it('walks the list with the arrows and goes to the film with Enter', async () => {
  const { user, go } = show()
  await user.type(box(), 'fron')
  await screen.findByRole('listbox')

  await user.keyboard('{ArrowDown}')
  const active = box().getAttribute('aria-activedescendant')
  expect(document.getElementById(active!)?.textContent).toContain('Fronteira')
  await user.keyboard('{ArrowDown}{ArrowDown}{ArrowUp}{Enter}')
  expect(go).toHaveBeenCalledWith('/nome/Q9000006')
})

it('goes to the results page with Enter and nothing chosen', async () => {
  const { user, go } = show()
  await user.type(box(), 'fron{Enter}')
  expect(go).toHaveBeenCalledWith('/buscar?q=fron')
})

it('goes where a click on an option says', async () => {
  const { user, go } = show()
  await user.type(box(), 'fron')
  await user.click(await screen.findByRole('option', { name: /^Fronteira/ }))
  expect(go).toHaveBeenCalledWith('/filme/tt9000401')
})

it('closes the list with Escape', async () => {
  const { user } = show()
  await user.type(box(), 'fron')
  await screen.findByRole('listbox')
  await user.keyboard('{Escape}')
  expect(screen.queryByRole('listbox')).toBeNull()
  expect(box().getAttribute('aria-expanded')).toBe('false')
})

it('takes the focus with "/" outside a field', async () => {
  const { user } = show()
  await user.keyboard('/')
  expect(document.activeElement).toBe(box())
  expect(box()).toHaveProperty('value', '')
})

describe('GlobalSearch, recent searches (#659)', () => {
  /** Focuses the empty box and gives the recent list's rows. */
  const recent = async (user: ReturnType<typeof userEvent.setup>) => {
    await user.click(box())
    const list = screen.queryByRole('listbox', { name: SEARCH.recent.list })
    return list
      ? within(list)
          .getAllByRole('option')
          .map((option) => option.textContent)
      : []
  }

  it('remembers an opened film and a search, the newest first', async () => {
    const first = show()
    await first.user.type(box(), 'fron')
    await first.user.click(
      await screen.findByRole('option', { name: /^Fronteira/ }),
    )
    await first.user.clear(box())
    await first.user.type(box(), 'lia{Enter}')
    cleanup()

    const { user, go } = show()
    expect(await recent(user)).toEqual([
      'lia',
      expect.stringContaining('Fronteira (2008)'),
    ])
    await user.keyboard('{ArrowDown}{ArrowDown}{Enter}')
    expect(go).toHaveBeenCalledWith('/filme/tt9000401')
  })

  it('keeps the last 8, a search done again only moves up', async () => {
    const { user } = show()
    for (const query of [
      'a1',
      'a2',
      'a3',
      'a4',
      'a5',
      'a6',
      'a7',
      'a8',
      'a9',
      'a3',
    ]) {
      await user.clear(box())
      await user.type(box(), `${query}{Enter}`)
    }
    await user.clear(box())
    await user.tab()

    expect(await recent(user)).toEqual([
      'a3',
      'a9',
      'a8',
      'a7',
      'a6',
      'a5',
      'a4',
      'a2',
    ])
  })

  it('empties the list with Limpar', async () => {
    const { user } = show()
    await user.type(box(), 'lia{Enter}')
    await user.clear(box())
    await user.tab()
    expect(await recent(user)).toEqual(['lia'])

    await user.click(screen.getByRole('button', { name: SEARCH.recent.clear }))
    expect(screen.queryByRole('listbox')).toBeNull()
    expect(document.activeElement).toBe(box())
    cleanup()
    expect(await recent(show().user)).toEqual([])
  })

  it('shows only what it can read of what the browser kept', async () => {
    const key = 'filmes:buscas-recentes'
    localStorage.setItem(key, '{not json')
    const first = show()
    expect(await recent(first.user)).toEqual([])
    cleanup()
    localStorage.setItem(
      key,
      JSON.stringify([
        7,
        { key: 'q:lia', href: '/buscar?q=lia', title: 'lia', meta: '' },
      ]),
    )
    expect(await recent(show().user)).toEqual(['lia'])
    cleanup()
    localStorage.setItem(key, '{}')
    expect(await recent(show().user)).toEqual([])
  })

  it('still searches when the browser keeps nothing', async () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked')
    })
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('blocked')
    })
    const { user, go } = show()
    expect(await recent(user)).toEqual([])
    await user.type(box(), 'lia{Enter}')
    expect(go).toHaveBeenCalledWith('/buscar?q=lia')
  })
})
