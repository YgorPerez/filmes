// `/listas`: her Listas with "Nova lista", none yet, a refusal, and the
// engine down.
import type { Meta, StoryObj } from '@storybook/react-vite'
import type { FilmListJson } from '@filmes/engine'
import { expect, within } from 'storybook/test'
import { MY_LISTS_COPY } from './film-list.copy'
import { MyListsScreen } from './film-lists'

const list = (
  id: string,
  title: string,
  fields: Partial<FilmListJson> = {},
): FilmListJson => ({
  id,
  owner: 'ana',
  title,
  description: null,
  ranked: false,
  visibility: 'public',
  createdOn: '2026-11-20',
  editedOn: '2026-11-20',
  clonedFrom: null,
  items: [
    { film: 'tt9000101', title: 'O Farol de Areia', year: 2012, note: null },
  ],
  ...fields,
})

const meta = {
  component: MyListsScreen,
  parameters: { layout: 'fullscreen' },
  args: {
    lists: [
      list('a', 'Faróis e marés', { ranked: true }),
      list('b', 'Só para mim', { visibility: 'private', items: [] }),
    ],
    done: 'criada',
  },
} satisfies Meta<typeof MyListsScreen>

export default meta

type Story = StoryObj<typeof meta>

export const WithLists: Story = {
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await expect(
      page.getByRole('link', { name: /^Só para mim/ }),
    ).toHaveAttribute('href', '/listas/b')
    await expect(page.getByRole('status')).toHaveTextContent(
      MY_LISTS_COPY.done.criada,
    )
    await expect(
      page.getByRole('textbox', { name: 'Título' }).closest('form'),
    ).toHaveAttribute('action', '/lista/criar')
  },
}

export const None: Story = {
  args: { lists: [], done: undefined },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByText(MY_LISTS_COPY.empty),
    ).toBeVisible()
  },
}

export const Refused: Story = {
  args: { lists: [], done: undefined, refusal: 'longo' },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole('alert')).toHaveTextContent(
      MY_LISTS_COPY.refusals.longo,
    )
  },
}

export const Unavailable: Story = {
  args: { lists: null, done: undefined },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole('alert')).toHaveTextContent(
      MY_LISTS_COPY.unavailable,
    )
  },
}

/** A Lista just deleted, its id escaped in the link of one that stays. */
export const Deleted: Story = {
  args: { lists: [list('faróis-1', 'Faróis')], done: 'excluida' },
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await expect(page.getByRole('status')).toHaveTextContent('Lista excluída.')
    await expect(page.getByRole('link', { name: /^Faróis/ })).toHaveAttribute(
      'href',
      '/listas/far%C3%B3is-1',
    )
  },
}

/** A refusal while the engine is down: both are said. */
export const RefusedAndUnavailable: Story = {
  args: { lists: null, done: undefined, refusal: 'titulo' },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement)
        .getAllByRole('alert')
        .map((a) => a.textContent),
    ).toEqual([MY_LISTS_COPY.refusals.titulo, MY_LISTS_COPY.unavailable])
  },
}
