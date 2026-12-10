// A Lista as anyone sees it (`/u/<handle>/lista/<id>`): numbered with
// posters and notes, to another Pessoa who may copy it, to her with
// "Editar", empty, and with its Curtidas and comments (#602); and the
// shelf of her Listas on the Perfil.
import type { Meta, StoryObj } from '@storybook/react-vite'
import type { FilmListJson } from '@filmes/engine'
import { expect, within } from 'storybook/test'
import { FilmListScreen, FilmListSkeleton, ListShelf } from './film-list'
import { dark } from './ds/theme-decorators'
import { FILM_LIST } from './film-list.copy'
import { Reactions } from './reactions'
import { REACTIONS_DATA } from './reactions.fixture'
import farol from './fixture-posters/tt9000101.svg?url'
import milagres from './fixture-posters/tt9000601.svg?url'

const LIST: FilmListJson = {
  id: 'farois-1',
  owner: 'ana',
  title: 'Faróis e marés',
  description: 'Filmes de mar, na ordem em que eu reveria.',
  ranked: true,
  visibility: 'public',
  createdOn: '2026-11-20',
  editedOn: '2026-11-20',
  clonedFrom: null,
  items: [
    {
      film: 'tt9000101',
      title: 'O Farol de Areia',
      year: 2012,
      note: 'O farol no fim, e a areia que não para.',
    },
    { film: 'tt9000601', title: 'Os Milagres', year: 2019, note: null },
    {
      film: 'tt9000102',
      title: 'Maré Baixa, um título bem mais comprido que os outros',
      year: 2015,
      note: 'Sem pôster: o título fica na capa.',
    },
  ],
}

const meta = {
  component: FilmListScreen,
  parameters: { layout: 'fullscreen' },
  args: {
    list: LIST,
    name: 'Ana',
    covers: { tt9000101: farol, tt9000601: milagres, tt9000102: null },
    viewer: 'visitor',
  },
} satisfies Meta<typeof FilmListScreen>

export default meta

type Story = StoryObj<typeof meta>

export const Visitor: Story = {
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await expect(
      page.getByRole('heading', { level: 1, name: LIST.title }),
    ).toBeVisible()
    await expect(
      page.getByRole('heading', { level: 2, name: /^1º O Farol/ }),
    ).toBeVisible()
    await expect(
      page.getAllByRole('heading', { level: 2 }).map((h) => h.textContent),
    ).toEqual([
      '1º O Farol de Areia (2012)',
      '2º Os Milagres (2019)',
      `3º ${LIST.items[2]?.title} (2015)`,
    ])
    await expect(page.getByText(/O farol no fim/)).toBeVisible()
    // The way back is her Perfil, at her Listas.
    await expect(
      page.getByRole('link', { name: 'Perfil de Ana' }),
    ).toHaveAttribute('href', '/u/ana#listas')
    await expect(page.queryByRole('button')).toBeNull()
    await expect(page.queryByRole('link', { name: FILM_LIST.edit })).toBeNull()
    // A visitor has no film page to open: `/filme` is behind the login.
    await expect(page.queryByRole('link', { name: /O Farol/ })).toBeNull()
  },
}

export const AnotherPessoa: Story = {
  args: { viewer: 'other', list: { ...LIST, ranked: false } },
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await expect(
      page.getByRole('button', { name: FILM_LIST.clone }),
    ).toBeVisible()
    await expect(page.queryByText('1º')).toBeNull()
    // Each film opens its page for whoever is logged in (#1039).
    await expect(
      page.getByRole('link', { name: 'O Farol de Areia (2012)' }),
    ).toHaveAttribute('href', '/filme/tt9000101')
    await expect(canvasElement.querySelector('input[name=id]')).toHaveAttribute(
      'value',
      'farois-1',
    )
  },
}

export const Hers: Story = {
  args: { viewer: 'owner', list: { ...LIST, visibility: 'private' } },
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await expect(
      page.getByRole('link', { name: FILM_LIST.edit }),
    ).toHaveAttribute('href', '/listas/farois-1')
    await expect(page.getByText(FILM_LIST.private)).toBeVisible()
  },
}

export const Empty: Story = {
  args: { list: { ...LIST, items: [], description: null } },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByText(FILM_LIST.empty)).toBeVisible()
  },
}

/** A public Lista with its Curtidas and comments under the films. */
export const WithReactions: Story = {
  args: {
    viewer: 'other',
    reactions: (
      <Reactions
        data={{ ...REACTIONS_DATA, target: 'list:farois-1' }}
        back="/u/ana/lista/farois-1"
      />
    ),
  },
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await expect(
      page.getByRole('region', { name: 'Curtidas e comentários' }),
    ).toBeVisible()
  },
}

export const Shelf: StoryObj<typeof ListShelf> = {
  render: () => (
    <div className="mx-auto max-w-[720px] px-2xl py-3xl">
      <ListShelf
        lists={[
          LIST,
          { ...LIST, id: 'b', title: 'Para rever', ranked: false, items: [] },
        ]}
        href={(list) => `/u/ana/lista/${list.id}`}
        more={{ href: '/listas', text: FILM_LIST.shelf.mine }}
      />
    </div>
  ),
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await expect(
      page.getByRole('link', { name: 'Para rever' }),
    ).toHaveAttribute('href', '/u/ana/lista/b')
    await expect(page.getByText('0 filmes')).toBeVisible()
    await expect(page.getByText('3 filmes')).toBeVisible()
    await expect(
      page.getByRole('link', { name: FILM_LIST.shelf.mine }),
    ).toHaveAttribute('href', '/listas')
  },
}

/** A Perfil with no public Lista says so. */
export const EmptyShelf: StoryObj<typeof ListShelf> = {
  render: () => <ListShelf lists={[]} href={() => ''} />,
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByText('Nenhuma Lista pública ainda.'),
    ).toBeVisible()
  },
}

/** While it loads: the screen's own shape, no spinner. */
export const Loading: Story = {
  render: () => <FilmListSkeleton />,
  play: async ({ canvasElement }) => {
    await expect(canvasElement.querySelector('[aria-busy]')).toBeTruthy()
  },
}

export const Dark: Story = { decorators: [dark] }
