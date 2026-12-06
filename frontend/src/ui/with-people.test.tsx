// @vitest-environment jsdom
// "Com" (#650): the people of the Com fulano, picked from the Catálogo's
// people as the Dono types, each a chip over the field the form posts
// (`com`, the QIDs by comma). Before the JavaScript, a field of QIDs. The
// Catálogo search (a server function) is faked at its edge.
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { renderToString } from 'react-dom/server'
import { afterEach, beforeEach, expect, it, vi } from 'vite-plus/test'
import { WithPeople } from './with-people'
import { WITH_PEOPLE } from './with-people.copy'

const asked = vi.hoisted(() => [] as [string, string][])

const PEOPLE: Record<string, string> = {
  Q9000006: 'Lia Moura',
  Q9000001: 'Helena Prado',
}

vi.mock('./kit/film-search', () => ({
  searchCatalog: (query: string, scope: string) => {
    asked.push([query, scope])
    const people = Object.entries(PEOPLE)
      .filter(
        ([id, label]) =>
          id === query || label.toLowerCase().includes(query.toLowerCase()),
      )
      .map(([id, label]) => ({
        id,
        label,
        links: ['director'],
        filmCount: 2,
        knownFor: [],
        exact: id === query,
      }))
    return Promise.resolve({
      query,
      found: { query, films: [], people, genres: [], series: [] },
    })
  },
}))

beforeEach(() => {
  asked.length = 0
})

afterEach(cleanup)

/** What the form would post in `com`. */
const posted = (container: HTMLElement) =>
  container.querySelector<HTMLInputElement>('input[name="com"]')?.value

it('takes the people picked from the search, each once, and lets one go', async () => {
  const { container } = render(<WithPeople />)
  const user = userEvent.setup()

  await user.type(screen.getByRole('searchbox'), 'lia')
  await user.click(
    await screen.findByRole('button', { name: /^Usar Lia Moura/ }),
  )
  await user.type(screen.getByRole('searchbox'), 'helena')
  await user.click(
    await screen.findByRole('button', { name: /^Usar Helena Prado/ }),
  )

  expect(asked.every(([, scope]) => scope === 'people')).toBe(true)
  expect(screen.getByRole('searchbox')).toHaveProperty('value', '')
  await user.click(
    screen.getByRole('button', { name: WITH_PEOPLE.remove('Lia Moura') }),
  )
  expect(screen.queryByText('Lia Moura')).toBeNull()
  expect(posted(container)).toBe('Q9000001')
})

it('names the people it starts with, looked up by QID', async () => {
  const { container } = render(<WithPeople initial={['Q9000006']} />)

  expect(await screen.findByText('Lia Moura')).toBeTruthy()
  await waitFor(() => expect(asked).toEqual([['Q9000006', 'people']]))
  expect(posted(container)).toBe('Q9000006')
})

it('is a field of QIDs before the JavaScript', () => {
  const html = renderToString(<WithPeople initial={['Q9000006']} />)
  const page = new DOMParser().parseFromString(html, 'text/html')
  const field = page.querySelector<HTMLInputElement>('input[name="com"]')

  expect(field?.type).toBe('text')
  expect(field?.value).toBe('Q9000006')
  expect(page.body.textContent).toContain(WITH_PEOPLE.label)
})
