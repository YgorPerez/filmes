import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, userEvent, within } from 'storybook/test'
import { homeRows } from '@filmes/finder/home'
import {
  FINDER_MENU_ITEM,
  FinderBarActions,
  FinderHome,
  type HomeFilm,
} from './finder-home'
import { dark, SAMPLE_FILMS } from './theme-decorators'

const films: HomeFilm[] = SAMPLE_FILMS.map((film) => ({
  id: film.id,
  title: film.title,
  year: film.year,
  synopsis:
    'Uma história contada a partir de quem a viveu, numa cidade que muda mais rápido que as pessoas.',
  runtimeMinutes: 120,
}))
const shelves = [
  { slug: 'para-voce', title: 'Para você', films },
  { slug: 'leve', title: 'Leve', films: films.toReversed() },
  { slug: 'da-sua-lista', title: 'Da sua lista', films: films.slice(1) },
  { slug: 'lancamentos', title: 'Lançamentos', films: films.slice(2) },
  { slug: 'aposta', title: 'Aposta', films: films.slice(0, 2) },
]
const unfinished = [{ ...films[1]!, position: 45 * 60_000 }]

const meta = {
  title: 'Design system/Finder home',
  component: FinderHome,
  parameters: { axe: true, tapTargets: true, layout: 'fullscreen' },
  decorators: [dark],
  args: {
    rows: homeRows({ shelves, unfinished }),
    href: (id: string) => '#' + id,
    heading: 'Prateleiras de Iara',
    empty: <p>Ainda não há Prateleiras para este perfil.</p>,
    // A story never plays YouTube: the device says it cannot afford it.
    trailerDevice: { lowMemory: true },
  },
} satisfies Meta<typeof FinderHome>

export default meta
type Story = StoryObj<typeof meta>

/** The hero leads with the first of Para você, the rows follow the map's
 * order, and the arrows walk the cards as a D-pad does. */
export const Home: Story = {
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await expect(
      page.getByRole('heading', { level: 2, name: films[0]!.title }),
    ).toBeVisible()
    const titles = page
      .getAllByRole('heading', { level: 2 })
      .slice(1)
      .map((h) => h.textContent)
    await expect(titles).toEqual([
      'Continuar assistindo',
      'Para você',
      'Leve',
      'Da sua lista',
      'Lançamentos',
      'Aposta',
    ])
    const [first] = page.getAllByRole('link', { name: /Central do Brasil/ })
    first!.focus()
    await userEvent.keyboard('{ArrowDown}')
    await expect(
      page.getAllByRole('link', { name: /^Cidade de Deus/ })[0],
    ).toHaveFocus()
    await userEvent.keyboard('{ArrowRight}')
    await expect(
      page.getAllByRole('link', { name: /^Central do Brasil, 1998$/ })[0],
    ).toHaveFocus()
  },
}

/** A device low on memory keeps the still and offers the trailer. */
export const TrailerOnRequest: Story = {
  args: {
    rows: homeRows({
      shelves: [
        {
          slug: 'para-voce',
          title: 'Para você',
          films: [
            {
              ...films[0]!,
              trailer: 'https://www.youtube.com/watch?v=abcDEF123',
            },
            ...films.slice(1),
          ],
        },
      ],
    }),
  },
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await expect(page.queryByTitle(/Trailer de/)).toBeNull()
    await expect(
      page.getByRole('button', { name: 'Ver trailer' }),
    ).toBeVisible()
  },
}

/** A group: the group's recommendation is Para você. */
export const Group: Story = {
  args: {
    heading: 'Sugestões para Iara e Teo',
    rows: homeRows({ shelves, group: films.slice(2) }),
  },
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await expect(
      page.getByRole('heading', { level: 2, name: films[2]!.title }),
    ).toBeVisible()
  },
}

/** Nothing yet. */
export const Empty: Story = {
  args: { rows: [] },
}

/** The bar's search and the avatars, whose menu holds Trocar perfis and the
 * settings: they show only once the avatars are tapped. */
export const BarActions: StoryObj<typeof FinderBarActions> = {
  render: () => (
    <div className="flex justify-end pb-48">
      <FinderBarActions
        explore="#explorar"
        label="Menu do perfil"
        viewers={[
          { name: 'Iara', avatar: { initial: 'I', color: 2 } },
          { name: 'Teo', avatar: { initial: 'T', color: 4 } },
        ]}
      >
        <p className="px-3 pt-1 pb-2 text-caption text-fg-2">Casa do Bruno</p>
        <a href="#perfis" className={FINDER_MENU_ITEM}>
          Trocar perfis
        </a>
        <a href="#perfil" className={FINDER_MENU_ITEM}>
          Perfil
        </a>
      </FinderBarActions>
    </div>
  ),
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await expect(page.getByRole('link', { name: 'Explorar' })).toBeVisible()
    const perfil = page.getByRole('link', { name: 'Perfil', hidden: true })
    await expect(perfil).not.toBeVisible()
    await userEvent.click(page.getByLabelText('Menu do perfil'))
    await expect(perfil).toBeVisible()
    await userEvent.keyboard('{Escape}')
    await expect(perfil).not.toBeVisible()
  },
}
