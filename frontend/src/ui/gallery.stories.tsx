// Explorar, the Galeria (#556, #1478): the tabs, the title search, the
// grid of tapes, the count and its order, "Mais filmes" (#894), and the
// quick filters and Mais filtros over the grid.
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
  args: { gallery: { ...GALLERY_PAGE, total: 148157 } },
  render: (args) => (
    <div className="max-[560px]:max-w-[390px]">
      <GalleryScreen {...args} />
    </div>
  ),
  play: async ({ canvasElement, args }) => {
    const page = within(canvasElement)
    const count = page.getByText('148.157')
    await expect(count).toBeVisible()
    const rate = page
      .getByRole('link', { name: 'Dar notas' })
      .getBoundingClientRect()
    for (const item of [
      count,
      page.getByText('Mais votados', { selector: 'summary span' }),
    ]) {
      const box = item.getBoundingClientRect()
      await expect(box.top).toBeLessThan(rate.bottom)
      await expect(box.bottom).toBeGreaterThan(rate.top)
      await expect(item.scrollWidth).toBeLessThanOrEqual(item.clientWidth)
    }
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

/** The Séries de TV (#531): "Séries" is the current kind, and the grid says séries. */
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
    await expect(page.getByText('3')).toBeVisible()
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
    await expect(page.getByText('0')).toBeVisible()
  },
}

/** The filters open, with two on (#989): before the script hands the
 * screen a way to apply them, the quick chips are menus of links and Mais
 * filtros a disclosure with the GET form, each value a three-way radio,
 * the quick ones too, since the form sends the whole query. */
export const FiltersOpen: Story = {
  args: { search: { genero: 'Drama', visto: 'nao', ordem: 'nota' } },
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await expect(page.getByText('Gênero: Drama')).toBeVisible()
    // Já vi is the toggle triplo in the row (#1543).
    await expect(
      within(page.getByRole('group', { name: 'Já vi' })).getByRole('link', {
        name: 'Não vi',
      }),
    ).toHaveAttribute('aria-current', 'true')
    await userEvent.click(page.getByText('Mais filtros'))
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

/** A service of the address is on in the Onde assistir chip, whose menu
 * has the Casa's logos (#1177, #1478), with its chip to take it out. */
export const ServiceOn: Story = {
  args: { search: { servico: 8 }, onSearch: fn() },
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await userEvent.click(page.getByText('Onde assistir: Netflix'))
    await expect(
      within(page.getByRole('list', { name: 'Onde assistir' })).getByRole(
        'link',
        { name: 'Netflix', current: true },
      ),
    ).toBeVisible()
    await expect(
      page.getByRole('button', { name: 'Tirar Netflix' }),
    ).toBeVisible()
  },
}

/** A title search on top of a filter (#1478): the box says it, and the
 * people it finds are a row over the covers. */
export const Searched: Story = {
  args: {
    gallery: {
      ...GALLERY_PAGE,
      people: [
        { id: 'Q9000201', name: 'Helena Prado', role: 'director' },
        { id: 'Q9000202', name: 'Bruno Lage', role: 'cast' },
      ],
    },
    search: { q: 'helena', genero: 'Drama' },
    onSearch: fn(),
  },
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await expect(
      page.getByRole('searchbox', { name: 'Buscar no Catálogo' }),
    ).toHaveValue('helena')
    await expect(
      within(page.getByRole('navigation', { name: 'Pessoas' })).getAllByRole(
        'link',
      ),
    ).toHaveLength(2)
  },
}

/** "Mais filtros" opens in the middle on a wide screen, a bottom sheet on
 * the phone, with what the quick chips do not hold (#1478). */
export const MoreFilters: Story = {
  args: { onSearch: fn() },
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await userEvent.click(page.getByRole('button', { name: 'Mais filtros' }))
    const sheet = await within(document.body).findByRole('dialog', {
      name: 'Mais filtros',
    })
    await expect(
      within(sheet).queryByRole('heading', { name: 'Gênero' }),
    ).toBeNull()
    await expect(
      within(sheet).getByRole('heading', { name: 'País' }),
    ).toBeVisible()
    await userEvent.click(within(sheet).getByRole('button', { name: 'Fechar' }))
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

/** The Nota prevista order before her first stored set is there (#1703):
 * the most voted, and the caption says they are being computed. */
export const PredictedComputing: Story = {
  args: {
    gallery: { ...GALLERY_PAGE, computing: true },
    search: { ordem: 'prevista' },
  },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByText(
        'Calculando suas Notas previstas. Enquanto isso, os mais votados.',
      ),
    ).toBeVisible()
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
