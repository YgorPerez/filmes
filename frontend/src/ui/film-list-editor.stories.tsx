// Her Lista's editor: a numbered one, moved by the arrows and the keyboard
// in place, a search with a film to put in, an empty one, and a refusal.
import type { Meta, StoryObj } from '@storybook/react-vite'
import type { FilmListJson } from '@filmes/engine'
import { expect, userEvent, within } from 'storybook/test'
import { LIST_EDITOR, MY_LISTS_COPY } from './film-list.copy'
import { FilmListEditor } from './film-list-editor'

const LIST: FilmListJson = {
  id: 'farois-1',
  owner: 'ana',
  title: 'Faróis e marés',
  description: 'Filmes de mar.',
  ranked: true,
  visibility: 'private',
  createdOn: '2026-11-20',
  editedOn: '2026-11-20',
  clonedFrom: null,
  items: [
    {
      film: 'tt9000101',
      title: 'O Farol de Areia',
      year: 2012,
      note: 'O farol no fim.',
    },
    { film: 'tt9000601', title: 'Os Milagres', year: 2019, note: null },
    { film: 'tt9000102', title: 'Maré Baixa', year: 2015, note: null },
  ],
}

const meta = {
  component: FilmListEditor,
  parameters: { layout: 'fullscreen' },
  args: { list: LIST, search: null },
} satisfies Meta<typeof FilmListEditor>

export default meta

type Story = StoryObj<typeof meta>

const { films } = LIST_EDITOR

export const Numbered: Story = {
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    const down = page.getByRole('button', {
      name: films.down('O Farol de Areia (2012)'),
    })
    await userEvent.click(down)
    await expect(down).toHaveFocus()
    await expect(
      page.getAllByRole('heading', { level: 3 })[0],
    ).toHaveTextContent('Os Milagres')
    await expect(page.getByText(LIST_EDITOR.unsaved)).toBeVisible()
  },
}

export const WithSearch: Story = {
  args: {
    list: { ...LIST, ranked: false },
    done: 'salva',
    search: {
      query: 'ponte',
      found: {
        query: 'ponte',
        films: [
          {
            id: 'tt9000801',
            title: 'A Ponte',
            year: 2020,
            votes: 4200,
            rating: null,
            directors: ['Helena Prado'],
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
    },
  },
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await userEvent.click(page.getByRole('button', { name: /^Pôr A Ponte/ }))
    // The film goes at the end of what the form posts.
    const films = [
      ...canvasElement.querySelectorAll<HTMLInputElement>('input[name=filme]'),
    ].map((input) => input.value)
    await expect(films).toEqual([...LIST.items.map((i) => i.film), 'tt9000801'])
  },
}

export const Empty: Story = {
  args: { list: { ...LIST, items: [], description: null } },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByText(films.empty)).toBeVisible()
  },
}

export const Refused: Story = {
  args: { refusal: 'titulo' },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole('alert')).toHaveTextContent(
      MY_LISTS_COPY.refusals.titulo,
    )
  },
}

/** The longest Lista: only the rows near the screen are drawn, and the form
 * still holds all 500 films. */
export const FiveHundred: Story = {
  args: {
    list: {
      ...LIST,
      items: Array.from({ length: 500 }, (_, i) => ({
        film: `tt${String(9100000 + i)}`,
        title: `Filme ${i + 1}`,
        year: 1950 + (i % 75),
        note: i % 7 === 0 ? `Nota do filme ${i + 1}.` : null,
      })),
    },
  },
  play: async ({ canvasElement }) => {
    await expect(canvasElement.querySelectorAll('ol > li').length).toBeLessThan(
      100,
    )
    await expect(
      canvasElement.querySelectorAll('input[name=filme]'),
    ).toHaveLength(500)
  },
}
