// The Galeria (#556): the grid of tapes, the count, "Mais filmes" (#894),
// and the filters, a sheet on the phone and a column from 900px.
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

const isPhone = () => window.innerWidth < 900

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
    await expect(
      within(canvasElement).getByRole('button', {
        name: 'Carregando mais filmes…',
      }),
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
    await expect(
      page.getByText('Nenhum filme com esses filtros.'),
    ).toBeVisible()
    await expect(page.getByText('0 filmes')).toBeVisible()
  },
}

/** The filters open, with two on: on the phone the sheet, from 900px the
 * column, always there. */
export const FiltersOpen: Story = {
  args: { search: { genero: 'Drama', visto: 'nao', ordem: 'nota' } },
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    if (isPhone())
      await userEvent.click(page.getByRole('button', { name: 'Filtros · 2' }))
    const form = within(document.body).getByRole('search', { name: 'Filtros' })
    await expect(form).toBeVisible()
    await expect(within(form).getByLabelText('Gênero')).toHaveValue('Drama')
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
      within(canvasElement).getByText('A Galeria não abriu agora.'),
    ).toBeVisible()
  },
}
