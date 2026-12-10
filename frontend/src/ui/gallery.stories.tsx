// The Galeria (#556): the grid of tapes, the count, "Mais filmes" (#894),
// and the filters over the grid (#989).
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, fn, userEvent, within } from 'storybook/test'
import { GalleryScreen } from './gallery'
import { GALLERY_PAGE } from './gallery.fixture'

const meta = {
  component: GalleryScreen,
  args: {
    gallery: GALLERY_PAGE,
    search: {},
    more: { more: fn(), loading: false, failed: false },
  },
} satisfies Meta<typeof GalleryScreen>

export default meta

type Story = StoryObj<typeof meta>

export const FirstPage: Story = {
  play: async ({ canvasElement, args }) => {
    const page = within(canvasElement)
    await expect(page.getByText('1.234 filmes')).toBeVisible()
    await expect(
      page.getByRole('link', { name: 'Pequenos Milagres (2019)' }),
    ).toBeVisible()
    await userEvent.click(page.getByRole('button', { name: 'Mais filmes' }))
    await expect(args.more?.more).toHaveBeenCalled()
  },
}

/** The next page is on its way. */
export const LoadingMore: Story = {
  args: { more: { more: fn(), loading: true, failed: false } },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole('status')).toHaveTextContent(
      'Carregando mais filmes…',
    )
  },
}

/** The Séries de TV (#531): "Séries" is the current kind, and the count
 * and the grid say séries. */
export const Shows: Story = {
  args: {
    gallery: {
      ...GALLERY_PAGE,
      films: [
        {
          id: 'tt9050701',
          title: 'Vila Serena',
          year: 2019,
          rating: '8,4',
          poster: null,
          seen: null,
          watchlist: null,
        },
        {
          id: 'tt9050702',
          title: 'O Vale Calado',
          year: 2023,
          rating: '8,1',
          poster: null,
          seen: 8,
          watchlist: null,
        },
        {
          id: 'tt9050703',
          title: 'Estação Norte',
          year: 2015,
          rating: '7,6',
          poster: null,
          seen: null,
          watchlist: null,
        },
      ],
      total: 3,
      more: false,
    },
    search: { tipo: 'serie' },
  },
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await expect(page.getByText('3 séries')).toBeVisible()
    await expect(
      page.getByRole('link', { name: 'Séries', current: 'page' }),
    ).toBeVisible()
    await expect(
      page.getByRole('link', { name: 'Vila Serena (2019)' }),
    ).toBeVisible()
  },
}

/** No film passes the filters: the way back to the whole Galeria. */
export const Empty: Story = {
  args: {
    gallery: { ...GALLERY_PAGE, films: [], total: 0, more: false },
    search: { genero: 'Horror', nota: 8.5 },
  },
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await expect(page.getByText('Nenhum filme com esses filtros')).toBeVisible()
    await expect(page.getByText('0 filmes')).toBeVisible()
  },
}

/** The filters open, with two on (#989): before the script hands the
 * screen a way to apply them, a disclosure with the GET form, each value
 * a three-way radio. */
export const FiltersOpen: Story = {
  args: { search: { genero: 'Drama', visto: 'nao', ordem: 'nota' } },
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await userEvent.click(page.getByText('Filtros · 2'))
    const form = page.getByRole('search', { name: 'Filtros' })
    await expect(form).toBeVisible()
    await expect(
      within(form).getByRole('radio', { name: 'Incluir Drama' }),
    ).toBeChecked()
  },
}

/** The curated list and the award of the address are boxes of the form;
 * the top rated is a shelf, not a box, and the form carries it along
 * (#658, #931). */
export const EditorialFilters: Story = {
  args: {
    search: {
      curadoria: 'Q42369',
      premio: 'Q179808-indicado',
      maior_nota: 'sim',
    },
  },
  play: async ({ canvasElement }) => {
    const form = within(canvasElement).getByRole<HTMLFormElement>('search', {
      name: 'Filtros',
      hidden: true,
    })
    const box = (name: string) =>
      within(form).getByRole('radio', { name, hidden: true })
    await expect(box('Incluir Competição de Cannes')).toBeChecked()
    await expect(box('Incluir Criterion Collection')).not.toBeChecked()
    // The nominees' old link is a value of its own.
    await expect(box('Incluir Palma de Ouro (indicados)')).toBeChecked()
    await expect(box('Excluir Palma de Ouro')).not.toBeChecked()
    await expect(
      within(form).queryByRole('checkbox', {
        name: 'Os 250 de maior nota',
        hidden: true,
      }),
    ).toBeNull()
    await expect(new FormData(form).get('maior_nota')).toBe('sim')
  },
}

/** A service of the address is on in the row of logos above the grid, with
 * its chip to take it out (#1177). */
export const ServiceOn: Story = {
  args: { search: { servico: 8 }, onSearch: fn() },
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    const row = page.getByRole('navigation', { name: 'Onde assistir' })
    await expect(
      within(row).getByRole('link', { name: 'Netflix, filtro ligado' }),
    ).toBeVisible()
    await expect(
      page.getByRole('button', { name: 'Tirar Netflix' }),
    ).toBeVisible()
  },
}

/** Under a streaming service (#559): how far it looked in place of the
 * count, and "Procurar mais" when the page stopped at the reach. */
export const LookedFor: Story = {
  args: {
    gallery: {
      ...GALLERY_PAGE,
      films: GALLERY_PAGE.films.slice(0, 5),
      streaming: { looked: 200, stopped: true },
    },
    search: { servico: '8,337' },
  },
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await expect(
      page.getByText('Procurei nos 200 mais votados com esses filtros'),
    ).toBeVisible()
    await expect(
      page.getByRole('button', { name: 'Procurar mais' }),
    ).toBeVisible()
  },
}

/** The streaming filter is off (no TMDB key): the engine's warning. */
export const StreamingOff: Story = {
  args: {
    gallery: {
      ...GALLERY_PAGE,
      warnings: [
        'O filtro de streaming não vale agora: sem a chave do TMDB (FILMES_TMDB_CHAVE), não há como saber onde cada filme está.',
      ],
    },
    search: { servico: '8' },
  },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole('status')).toBeVisible()
  },
}

/** The engine cannot run here. */
export const Unavailable: Story = {
  args: { gallery: null },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByText('Não deu para abrir a Galeria agora.'),
    ).toBeVisible()
  },
}
