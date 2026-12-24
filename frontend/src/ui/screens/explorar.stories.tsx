import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, fn, userEvent, waitFor, within } from 'storybook/test'
import { GalleryScreen } from '../gallery'
import { GridRate } from '../grid-rate'
import { choosePosterSize } from '../poster-grid'
import { STORY_SENDS } from '../card-marks.fixture'
import { onScreen } from './screen.fixture'
import { SAMPLE_CARDS } from './title-samples.fixture'

// `/explorar`, Explorar's grid (#989) as a Dono reads it: the filters'
// band, the services' row and the posters, with Já vi and Quero ver. The
// phone's and the TV's are in `packages/finder/explore-chips.stories.tsx`.

const option = (id: string, label: string, films: number) => ({
  id,
  label,
  films,
})

export default {
  title: 'Screens/Explorar',
  component: GalleryScreen,
  ...onScreen('/explorar'),
  args: {
    gallery: {
      films: SAMPLE_CARDS,
      total: 1284,
      more: false,
      options: {
        genres: [
          option('Drama', 'Drama', 640),
          option('Comedy', 'Comédia', 410),
          option('Crime', 'Crime', 230),
        ],
        countries: [option('Q155', 'Brasil', 312)],
        languages: [option('Q5146', 'português', 330)],
        moods: ['leve', 'pra rir', 'tenso'],
        services: [
          { id: 8, name: 'Netflix' },
          { id: 119, name: 'Prime Video' },
        ],
        curatedLists: [],
        awards: [],
        topRated: { size: 250, minVotes: 25000 },
        tags: [],
        serviceRow: [
          { id: 8, name: 'Netflix', logo: null },
          { id: 119, name: 'Prime Video', logo: null },
        ],
      },
    },
    search: {},
    onSearch: fn(),
    sessions: [],
    sends: STORY_SENDS,
  },
} satisfies Meta<typeof GalleryScreen>

export const Web: StoryObj<typeof GalleryScreen> = {}

/** With filters on: each in the chosen look, a seat, and none of them the
 * action's full velvet. */
export const Filtered: StoryObj<typeof GalleryScreen> = {
  args: {
    search: {
      tipo: 'filme',
      visto: 'nao',
      genero: 'Drama',
      'sem-genero': 'Crime',
    },
  },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByRole('button', { name: 'Tirar Drama' }),
    ).toBeVisible()
    await expect(
      canvasElement.querySelector('main :is(a, button)[class~="bg-brand"]'),
    ).toBeNull()
  },
}

/** Dar notas on (#3174): the chip lit like a filter, over the same posters. */
export const Rating: StoryObj<typeof GalleryScreen> = {
  args: { search: { tipo: 'filme' } },
  decorators: [
    (Story) => (
      <GridRate
        value={{
          on: true,
          href: '/explorar?tipo=filme',
          toggle: fn(),
          draft: {},
          written: {},
          choose: fn(),
          foot: null,
        }}
      >
        <Story />
      </GridRate>
    ),
  ],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(
      canvas.getByRole('link', { name: 'Dar notas' }),
    ).toHaveAttribute('aria-current', 'true')
    await expect(canvas.getByRole('link', { name: /^Filmes/ })).toHaveAttribute(
      'href',
      expect.stringContaining('avaliar=1'),
    )
  },
}

/** Séries without Anime (#3172): the check, and the strike that says it. */
export const Kinds: StoryObj<typeof GalleryScreen> = {
  args: { search: { tipo: 'serie', 'sem-tipo': 'anime' } },
  play: async ({ canvasElement }) => {
    const kinds = within(
      within(canvasElement).getByRole('navigation', { name: 'Tipo de título' }),
    )
    await expect(
      kinds.getByRole('link', { name: /^Séries\s*, incluído$/ }),
    ).toHaveAttribute('aria-current', 'page')
    await expect(
      kinds.getByRole('link', { name: /^Anime\s*, excluído$/ }),
    ).not.toHaveAttribute('aria-current')
  },
}

/** Below a Nota, not seen, and without the Criterion nor the Top 250
 * (#3173): the chips of the row say each. */
export const TakenOut: StoryObj<typeof GalleryScreen> = {
  args: {
    search: {
      'sem-nota': 7,
      visto: 'nao',
      'sem-curadoria': 'Q1204187',
      'sem-maior_nota': 'sim',
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    for (const name of [
      /^Criterion\s*, excluído$/,
      /^Top 250\s*, excluído$/,
      /^Não vi\s*, incluído$/,
    ])
      await expect(canvas.getByRole('link', { name })).toBeVisible()
    await expect(
      canvas.getByRole('button', { name: 'Tirar sem Top 250' }),
    ).toBeInTheDocument()
  },
}

/** Filtros opens on Rápidos, Nota mínima and Já vi over the draft, and on
 * the main facets as chips (#2969), each filter in one place (#3131). */
export const Filters: StoryObj<typeof GalleryScreen> = {
  args: Filtered.args,
  play: async ({ canvasElement }) => {
    await userEvent.click(
      within(canvasElement).getByRole('button', { name: /^Filtros/ }),
    )
    const dialog = await within(document.body).findByRole(
      'dialog',
      { name: 'Filtros' },
      { timeout: 10_000 },
    )
    const quick = within(
      within(dialog).getByRole('region', { name: 'Rápidos' }),
    )
    await expect(quick.getAllByRole('button')).toHaveLength(1)
    await expect(quick.getByRole('link', { name: 'Não vi' })).toHaveAttribute(
      'aria-current',
      'true',
    )
    // A menu opens over the sheet, once it is up, and leaves it open.
    await Promise.all(dialog.getAnimations().map((move) => move.finished))
    await userEvent.click(quick.getByRole('button', { name: 'Nota mínima' }))
    await userEvent.click(
      await within(document.body).findByRole('menuitem', { name: '7 ou mais' }),
    )
    await waitFor(() =>
      expect(quick.getByRole('button', { name: 'Nota 7+' })).toBeVisible(),
    )
    await userEvent.click(
      within(dialog).getByRole('button', { name: 'Comédia' }),
    )
    await waitFor(() =>
      expect(
        within(dialog).getByText('2 escolhidos · 1 excluído'),
      ).toBeVisible(),
    )
  },
}

/** Ordenar is beside Filtros, whatever the chips do (#2942): the order, and
 * how many posters fit a line, three on a phone until she says so. */
export const Order: StoryObj<typeof GalleryScreen> = {
  play: async ({ canvasElement }) => {
    const button = within(canvasElement).getByRole('button', {
      name: 'Ordenar e exibir: Mais votados',
    })
    const filters = within(canvasElement).getByRole('button', {
      name: /^Filtros/,
    })
    const [mine, theirs] = [button, filters].map((each) =>
      each.getBoundingClientRect(),
    )
    await expect(mine?.height).toBeGreaterThanOrEqual(44)
    await expect(mine?.width).toBeGreaterThanOrEqual(44)
    await expect(mine?.height).toBe(theirs?.height)
    await expect(mine?.top).toBe(theirs?.top)
    await userEvent.click(button)
    const panel = within(
      await within(document.body).findByRole(
        'dialog',
        { name: 'Ordenar e exibir' },
        { timeout: 10_000 },
      ),
    )
    await expect(
      panel.getByRole('link', { name: 'Mais votados' }),
    ).toHaveAttribute('aria-current', 'true')
    const phone = window.innerWidth < 560
    const smallest = await panel.findByRole(
      'radio',
      { name: phone ? '4' : '6' },
      { timeout: 10_000 },
    )
    const line = () =>
      getComputedStyle(
        within(canvasElement).getByRole('list', { name: 'Títulos' }),
      ).gridTemplateColumns.split(' ').length
    await expect(line()).toBe(phone ? 3 : 5)
    try {
      await userEvent.click(smallest)
      await waitFor(() => expect(line()).toBe(phone ? 4 : 6))
    } finally {
      choosePosterSize('medium')
    }
  },
}
