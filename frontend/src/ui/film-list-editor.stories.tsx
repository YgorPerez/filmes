// Her Lista's editor: a numbered one, moved by the arrows and the keyboard
// in place, one dragged by a finger, a search with a film to put in, an empty one, and a refusal.
import type { Meta, StoryObj } from '@storybook/react-vite'
import type { FilmListJson } from '@filmes/engine'
import { expect, fireEvent, userEvent, waitFor, within } from 'storybook/test'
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

/** The films the form posts, in order, each with its note. */
const posted = (canvasElement: HTMLElement) => {
  const form = canvasElement.querySelector<HTMLFormElement>(
    'form[action="/lista/salvar"]',
  )
  const data = new FormData(form ?? undefined)
  return data.getAll('filme').map((film, i) => [film, data.getAll('nota')[i]])
}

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
    // At the end, the focus goes to the arrow that still moves it.
    await userEvent.keyboard('{Enter}')
    await expect(
      page.getByRole('button', { name: films.up('O Farol de Areia (2012)') }),
    ).toHaveFocus()
    await expect(posted(canvasElement)).toEqual([
      ['tt9000601', ''],
      ['tt9000102', ''],
      ['tt9000101', 'O farol no fim.'],
    ])
    await expect(
      page.getByText(/O Farol de Areia \(2012\) no 3º lugar de 3/u),
    ).toBeInTheDocument()
    await userEvent.click(
      page.getByRole('button', { name: films.up('Maré Baixa (2015)') }),
    )
    await expect(posted(canvasElement)[0]?.[0]).toBe('tt9000102')
  },
}

/** From `sm` up, each film is one line (#1107): the title, "+ comentário" and
 * the buttons side by side; a note written goes under its line. On a
 * phone, the three lines of before. */
export const OneLinePerFilm: Story = {
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    const row = canvasElement.querySelector<HTMLElement>(
      '[data-list-index="1"]',
    )
    if (!row) throw new Error('row missing')
    const title = within(row).getByRole('heading').getBoundingClientRect()
    const remove = within(row)
      .getByRole('button', { name: films.remove('Os Milagres (2019)') })
      .getBoundingClientRect()
    const wide = window.innerWidth >= 640
    await expect(remove.top < title.bottom).toBe(wide)
    await expect(row.getBoundingClientRect().height < 72).toBe(wide)
    await expect(
      page.getByRole('textbox', {
        name: films.note('O Farol de Areia (2012)'),
      }),
    ).toBeVisible()
  },
}

/** A finger drags the first film below the last by its handle (pointer
 * events, #925): the order changes, the focus stays on the film, and Salvar
 * with the warning stays at the bottom of the screen. */
export const TouchDrag: Story = {
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    const handles =
      canvasElement.querySelectorAll<HTMLElement>('[data-drag-handle]')
    const last = canvasElement.querySelector<HTMLElement>(
      '[data-list-index="2"]',
    )
    const first = handles[0]
    if (!first || !last) throw new Error('rows missing')
    const touch = { pointerId: 7, pointerType: 'touch', isPrimary: true }
    await fireEvent.pointerDown(first, { ...touch, button: 0 })
    await waitFor(() =>
      expect(canvasElement.querySelector('[data-list-index="0"]')).toHaveClass(
        'bg-sunken',
      ),
    )
    await fireEvent.pointerMove(window, {
      ...touch,
      clientY: last.getBoundingClientRect().bottom - 1,
    })
    await waitFor(() =>
      expect(page.getAllByRole('heading', { level: 3 })[2]).toHaveTextContent(
        'O Farol de Areia',
      ),
    )
    await fireEvent.pointerUp(window, touch)
    await waitFor(() =>
      expect(
        page.getByRole('button', { name: films.up('O Farol de Areia (2012)') }),
      ).toHaveFocus(),
    )
    const order = () => posted(canvasElement).map(([film]) => film)
    await expect(order()).toEqual(['tt9000601', 'tt9000102', 'tt9000101'])
    await expect(
      page.getByText('O Farol de Areia (2012) no 3º lugar de 3.'),
    ).toBeInTheDocument()
    const bar = page.getByRole('status')
    await expect(bar).toHaveTextContent(LIST_EDITOR.unsaved)
    await expect(bar.parentElement).toHaveClass('sticky')
    // A drag that ends in its own place changes nothing.
    const again = canvasElement.querySelector('[data-drag-handle]')
    if (!again) throw new Error('handle missing')
    await fireEvent.pointerDown(again, { ...touch, button: 0 })
    await fireEvent.pointerUp(window, touch)
    await expect(order()).toEqual(['tt9000601', 'tt9000102', 'tt9000101'])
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
    // With the JavaScript, the page's search opens in the combobox.
    await userEvent.click(page.getByRole('option', { name: /A Ponte/ }))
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
    // A move posts every film from the state, with the notes of the rows
    // that are not drawn.
    await userEvent.click(
      within(canvasElement).getByRole('button', {
        name: films.down('Filme 1 (1950)'),
      }),
    )
    const sent = posted(canvasElement)
    await expect(sent).toHaveLength(500)
    await expect(sent.slice(0, 2)).toEqual([
      ['tt9100001', ''],
      ['tt9100000', 'Nota do filme 1.'],
    ])
    await expect(sent[497]).toEqual(['tt9100497', 'Nota do filme 498.'])
  },
}
