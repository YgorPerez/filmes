// @vitest-environment jsdom
// The Queremos ver search on the Casa's page (#1104): each film found says
// who of the Casa saw it, asked once per film as the answers land.
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, it, vi } from 'vite-plus/test'
import type { Describe } from './film-lookup'
import { HouseholdListPanel } from './household-list'
import { LIST_SECTION } from './household-list.fixture'

vi.mock('./kit/film-search', () => ({
  searchFilms: (query: string) =>
    Promise.resolve({
      query,
      found: {
        query,
        films: [
          {
            id: 'tt9000301',
            title: 'Jardim Suspenso',
            year: 2017,
            votes: 12000,
            rating: 7.5,
            directors: [],
            brTitle: null,
            originalTitle: null,
            exact: false,
          },
        ],
        people: [],
        genres: [],
        series: [],
        shows: [],
      },
    }),
}))

afterEach(cleanup)

it('marks a film found that the Casa saw', async () => {
  const describe = vi.fn<Describe>((ids) =>
    Promise.resolve(
      Object.fromEntries(
        ids.map((id) => [id, 'vocês viram em 8 dez 2026'] as const),
      ),
    ),
  )
  const user = userEvent.setup()
  render(
    <HouseholdListPanel
      household="casa-do-bruno"
      section={LIST_SECTION}
      describe={describe}
    />,
  )

  const field = screen.getByRole('combobox', {
    name: 'Filme para Queremos ver',
  })
  await user.type(field, 'jardim')
  const option = await screen.findByRole('option', { name: /^Jardim Suspenso/ })
  await waitFor(() =>
    expect(option.textContent).toContain('vocês viram em 8 dez 2026'),
  )
  // Each film is asked once, however many answers bring it back.
  await user.type(field, ' s')
  expect(describe).toHaveBeenCalledTimes(1)
  expect(describe).toHaveBeenCalledWith(['tt9000301'])
})
