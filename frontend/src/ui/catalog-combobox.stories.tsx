// The one Catálogo search of the film pickers (#924): the list it offers as
// the Dono types, each film in the shared result row with its tape, walked
// with the arrows and taken with Enter; Enter never sends the form around
// it. The search is the fixture's answer, whatever is typed; the posters
// come from the stories' covers.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, fn, userEvent, waitFor, within } from 'storybook/test'
import { CatalogCombobox } from './catalog-combobox'
import { filmOptions } from './search-items'
import poster from './fixture-posters/tt9000101.svg?url'
import { SearchCoversProvider } from './kit/search-covers'
import { SEARCH_ANSWER } from './search-results.fixture'
import { SearchResultRow } from './search-result-row'
import { filmItem } from './search-items'

const covers = (films: readonly string[]) =>
  Promise.resolve(
    Object.fromEntries(
      films.map((id) => [id, id === 'tt9000401' ? poster : null]),
    ),
  )

const submitted = fn()

const meta = {
  component: CatalogCombobox<unknown>,
  args: {
    label: 'Filme para a Coleção',
    search: (query: string) => Promise.resolve({ ...SEARCH_ANSWER, query }),
    optionsOf: filmOptions,
    onPick: fn(),
  },
  decorators: [
    (Story) => (
      <SearchCoversProvider value={covers}>
        <form
          onSubmit={(event) => {
            event.preventDefault()
            submitted()
          }}
          className="min-h-[420px] max-w-[560px] p-2xl"
        >
          <Story />
        </form>
      </SearchCoversProvider>
    ),
  ],
} satisfies Meta<typeof CatalogCombobox<unknown>>

export default meta

type Story = StoryObj<typeof meta>

/** Typed: the films in the shared row, then the keyboard picks one. */
export const Keyboard: Story = {
  play: async ({ canvasElement, args }) => {
    submitted.mockClear()
    const page = within(canvasElement)
    const box = page.getByRole('combobox', { name: 'Filme para a Coleção' })
    await userEvent.type(box, 'fronteira')
    const list = await page.findByRole('listbox')
    await expect(within(list).getAllByRole('option')).toHaveLength(2)
    await expect(list).not.toHaveTextContent('tt9000401')
    await expect(list).toHaveTextContent('Rui Tavares · 40.000 votos')
    await userEvent.keyboard('{ArrowDown}{ArrowDown}')
    await expect(box).toHaveAttribute('aria-activedescendant')
    await userEvent.keyboard('{Enter}')
    await expect(args.onPick).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'tt9001903' }),
      expect.anything(),
    )
    await expect(submitted).not.toHaveBeenCalled()
    await expect(page.queryByRole('listbox')).toBeNull()
  },
}

/** Enter at once, before the search has answered (#1107): held, it takes
 * the first film when the answer lands. */
export const EnterBeforeAnswer: Story = {
  play: async ({ canvasElement, args }) => {
    submitted.mockClear()
    const page = within(canvasElement)
    const box = page.getByRole('combobox')
    await userEvent.type(box, 'fronteira{Enter}')
    await waitFor(() =>
      expect(args.onPick).toHaveBeenCalledWith(
        expect.objectContaining({ id: 'tt9000401' }),
        expect.anything(),
      ),
    )
    await expect(box).toHaveValue('')
    await expect(submitted).not.toHaveBeenCalled()
  },
}

/** Two films whose whole title is what she typed: Enter opens the list
 * instead of picking (#1107). */
export const SameTitle: Story = {
  args: {
    onPick: fn(),
    search: (query: string) =>
      Promise.resolve({
        query,
        found: {
          query,
          films: ['tt9012601', 'tt9012602'].map((id, i) => ({
            id,
            title: 'Reprise',
            year: i === 0 ? 2011 : 2004,
            votes: 1000,
            rating: 7.2,
            directors: [],
            brTitle: null,
            originalTitle: null,
            exact: true,
          })),
          people: [],
          genres: [],
          series: [],
          shows: [],
        },
      }),
  },
  play: async ({ canvasElement, args }) => {
    const page = within(canvasElement)
    await userEvent.type(page.getByRole('combobox'), 'Reprise{Enter}')
    const list = await page.findByRole('listbox')
    await expect(within(list).getAllByRole('option')).toHaveLength(2)
    await expect(args.onPick).not.toHaveBeenCalled()
  },
}

/** Esc closes the list and leaves the text. */
export const Escape: Story = {
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    const box = page.getByRole('combobox')
    await userEvent.type(box, 'fronteira')
    await page.findByRole('listbox')
    await userEvent.keyboard('{Escape}')
    await expect(page.queryByRole('listbox')).toBeNull()
    await expect(box).toHaveValue('fronteira')
  },
}

/** Nothing found: the field says so. */
export const None: Story = {
  args: {
    search: (query: string) =>
      Promise.resolve({
        query,
        found: {
          query,
          films: [],
          people: [],
          genres: [],
          series: [],
          shows: [],
        },
      }),
  },
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await userEvent.type(page.getByRole('combobox'), 'zzz')
    await expect(
      await page.findByText(/Nada no Catálogo com esse nome/),
    ).toBeVisible()
  },
}

/** The shared row alone: with the poster, and with the title on the tape. */
export const Rows: Story = {
  render: () => {
    const [found] = 'found' in SEARCH_ANSWER ? [SEARCH_ANSWER.found] : []
    return (
      <ul className="flex flex-col gap-md">
        {found?.films.map((film, i) => (
          <li key={film.id} className="flex">
            <SearchResultRow
              item={filmItem(film)}
              poster={i === 0 ? poster : null}
              aside={i === 0 ? 'sua nota 8 de 10' : undefined}
            />
          </li>
        ))}
      </ul>
    )
  },
}
