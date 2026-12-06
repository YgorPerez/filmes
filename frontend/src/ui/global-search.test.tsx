// @vitest-environment jsdom
// The search box of the top bar (#476): a GET form to `/buscar` before the
// JavaScript; with it, a combobox whose list offers the films and people
// of the Catálogo as the Dono types, walked with the arrows.
import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { renderToString } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'
import type { SearchAnswer } from '#/platform/catalog-search'
import { GlobalSearch } from './global-search'
import { SEARCH } from './search.copy'

afterEach(cleanup)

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

describe('GlobalSearch', () => {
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
})
