import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, within } from 'storybook/test'
import { STATS_PAGE } from '@filmes/finder/stats-page'
import { YearInReviewScreen } from '../stats-review'
import { BRUNO_REVIEW } from './people-stats-samples.fixture'
import { onScreen, STORY_OWNER } from './screen.fixture'
import { NO_TITLES } from './stats-opening-samples.fixture'

// `/pessoas/bruno/retrospectiva/2025`, Bruno's Retrospectiva of 2025 (#624):
// his year as a story, from his Estatísticas, for each kind (#3321).

export default {
  title: 'Screens/PessoaRetrospectiva',
  component: YearInReviewScreen,
  ...onScreen('/pessoas/bruno/retrospectiva/2025'),
  args: {
    slug: STORY_OWNER.person,
    own: true,
    year: 2025,
    page: BRUNO_REVIEW('all'),
    kind: 'all',
  },
} satisfies Meta<typeof YearInReviewScreen>

type Story = StoryObj<typeof YearInReviewScreen>

const regions = (page: HTMLElement) =>
  within(page)
    .getAllByRole('region')
    .map((region) => within(region).getAllByRole('heading')[0]?.textContent)

const link = (page: HTMLElement, choice: string, name: string) =>
  within(within(page).getByRole('navigation', { name: choice })).getByRole(
    'link',
    { name },
  )

/** The year whole: the story, then every section of the Estatísticas. */
const YEAR = [
  'As maiores Notas',
  'Marcos do ano',
  'Séries começadas',
  'Séries terminadas',
  'Quando você assistiu',
  'Suas notas',
  'Mês a mês',
  'Quem mais aparece',
  'O que mais aparece',
  'Contra o IMDb',
  'Mais vistos',
  'Progresso',
]

/** Tudo tells films and Séries together, and another year keeps it. */
export const Web: Story = {
  play: async ({ canvasElement }) => {
    await expect(link(canvasElement, STATS_PAGE.kinds, 'Tudo')).toHaveAttribute(
      'aria-current',
      'page',
    )
    await expect(link(canvasElement, STATS_PAGE.years, '2024')).toHaveAttribute(
      'href',
      '/pessoas/bruno/retrospectiva/2024',
    )
    await expect(regions(canvasElement)).toEqual([...YEAR, 'Sessões'])
    // The calendar is open on its highest bar.
    await expect(
      within(canvasElement).getByRole('button', {
        name: 'Novembro: 21 títulos',
      }),
    ).toHaveAttribute('aria-pressed', 'true')
    await expect(
      within(canvasElement).getByRole('list', {
        name: 'Trilogia Antes do Amanhecer: não visto em 2025: 1',
      }),
    ).toBeVisible()
  },
}

/** The Séries have the same story, without the Sessões; the kind goes
 * along to another year. */
export const Series: Story = {
  args: { kind: 'shows', page: BRUNO_REVIEW('shows') },
  play: async ({ canvasElement }) => {
    await expect(link(canvasElement, STATS_PAGE.years, '2024')).toHaveAttribute(
      'href',
      '/pessoas/bruno/retrospectiva/2024?tipo=series',
    )
    await expect(regions(canvasElement)).toEqual(YEAR)
    // The image to share tells of the Séries too (#3324).
    const image = within(canvasElement).getByRole('link', {
      name: 'Baixar imagem',
    })
    await expect(image).toHaveAttribute(
      'href',
      '/u/bruno/retrospectiva/2025/imagem.png?formato=story&tipo=series',
    )
    await expect(image).toHaveAttribute(
      'download',
      'retrospectiva-2025-bruno-series.png',
    )
  },
}

/** The films: no Série begun or finished among them. */
export const Filmes: Story = {
  args: { kind: 'films', page: BRUNO_REVIEW('films') },
  play: async ({ canvasElement }) => {
    await expect(regions(canvasElement)).toEqual([
      ...YEAR.filter((title) => !title.startsWith('Séries')),
      'Sessões',
    ])
  },
}

/** The animes, films and Séries: no Sessão chose for them. */
export const Anime: Story = {
  args: { kind: 'anime', page: BRUNO_REVIEW('anime') },
  play: async ({ canvasElement }) => {
    await expect(regions(canvasElement)).toEqual(YEAR)
  },
}

/** No anime in the year: it says so, with every choice still there. */
export const Vazia: Story = {
  args: {
    kind: 'anime',
    page: { ...BRUNO_REVIEW('anime'), opening: NO_TITLES },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(
      canvas.getByText('Você não tem nenhum anime com data em 2025.'),
    ).toBeVisible()
    await expect(link(canvasElement, STATS_PAGE.kinds, 'Tudo')).toBeVisible()
    await expect(link(canvasElement, STATS_PAGE.years, '2024')).toBeVisible()
    await expect(canvas.queryByText('Baixar imagem')).toBeNull()
  },
}

/** One year on offer is no choice. */
export const UmAno: Story = {
  args: {
    kind: 'films',
    page: { ...BRUNO_REVIEW('films'), reviewYears: [2025] },
  },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).queryByRole('navigation', {
        name: STATS_PAGE.years,
      }),
    ).toBeNull()
  },
}

/** A year not offered yet, with the way to its Estatísticas. */
export const Soon: Story = {
  args: { year: 2026, page: { soon: true, name: 'Bruno' } },
}
