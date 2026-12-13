// A Pessoa's Estatísticas page (#620): many films, few Notas, nothing seen,
// her own, a year and a year without films (#621), the engine out, and
// her Séries de TV under "Séries" and "Tudo" (#629).
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, userEvent, within } from 'storybook/test'
import { StatsScreen } from './stats'
import {
  EMPTY,
  EMPTY_YEAR,
  FEW,
  FULL,
  BRUNO_SHOWS_2025,
  HEAVY_YEAR,
  ONLY_SHOWS,
  WITH_SHOWS,
  YEAR,
  withTabs,
} from './stats.fixture'

const meta = {
  component: StatsScreen,
  parameters: { layout: 'fullscreen', axe: true },
  args: { slug: 'bruno', own: false, page: FULL },
} satisfies Meta<typeof StatsScreen>

export default meta

type Story = StoryObj<typeof meta>

/** Opens with the tiles, her Notas and the decades. */
const tilesNotasAndDecades = async (canvasElement: HTMLElement) => {
  const screen = within(canvasElement)
  const region = (name: string) => screen.getByRole('region', { name })
  await expect(
    screen.getByRole('heading', { level: 1, name: 'Estatísticas de Bruno' }),
  ).toBeTruthy()
  await expect(
    screen.getByRole('link', { name: 'Bruno' }).getAttribute('href'),
  ).toBe('/pessoas/bruno')
  for (const [value, label] of [
    ['412', 'filmes'],
    ['831', 'horas'],
    ['251', 'diretores'],
    ['38', 'países'],
  ])
    await expect(screen.getByText(value).nextSibling?.textContent).toBe(label)
  await expect(
    screen.getByText('3 filmes sem duração conhecida ficaram fora das horas.'),
  ).toBeTruthy()
  await expect(
    within(region('Notas')).getByText(
      '318 Notas de filmes, média 7,2 de 10. A Nota de 1 série fica fora desta conta.',
    ),
  ).toBeTruthy()
  await expect(
    within(region('Décadas')).getByRole('table').textContent,
  ).toContain('1990')
}

/** Turns a ranking from the most watched to the highest rated. */
const rankingTurns = async (canvasElement: HTMLElement) => {
  const screen = within(canvasElement)
  const region = (name: string) => screen.getByRole('region', { name })
  const genres = region('Gêneros')
  const list = () =>
    within(genres)
      .getAllByRole('listitem')
      .map((row) => row.querySelector('summary')?.textContent)
  await expect(list()).toEqual(['Drama260', 'Comédia98', 'Suspense64'])
  // One switch for the page turns every ranking (#1289).
  await expect(
    screen.getAllByRole('radiogroup', { name: 'Ordem das listas' }),
  ).toHaveLength(1)
  await userEvent.click(screen.getByRole('radio', { name: 'Nota' }))
  await expect(list()).toEqual(['Documentário8,6', 'Drama7,4'])
  await expect(
    within(region('Países'))
      .getAllByRole('listitem')
      .map((row) => row.querySelector('summary')?.textContent),
  ).toEqual(['Japão8,2'])
  await expect(screen.getByRole('radio', { name: 'Nota' })).toBeChecked()
}

/** Shows each part of the crew with films, and skips what it does not know. */
const crewAndUnknownSections = async (canvasElement: HTMLElement) => {
  const screen = within(canvasElement)
  const region = (name: string) => screen.getByRole('region', { name })
  await expect(
    screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent),
  ).toEqual([
    // Progresso under the totals, not buried at the end (#1455).
    'Progresso',
    'Calendário',
    'Notas',
    'Contra o IMDb',
    'Décadas',
    'Gêneros',
    'Países',
    'Idiomas',
    // The crew's lists in one card, a switch over them (#1455).
    'Elenco e equipe',
    'Temas',
    'Climas',
    'Filmes mais vistos',
  ])
  const crew = within(region('Elenco e equipe'))
  await expect(crew.getByRole('radio', { name: 'Diretores' })).toBeChecked()
  await expect(
    crew.getByRole('list', { name: 'Diretores mais vistos, por filmes' }),
  ).toBeVisible()
  await userEvent.click(crew.getByRole('radio', { name: 'Elenco' }))
  await expect(
    crew.getByRole('list', { name: 'Elenco mais vistos, por filmes' }),
  ).toBeVisible()
  await expect(
    within(region('Filmes mais vistos'))
      .getAllByRole('listitem')
      .map((row) => row.textContent),
  ).toEqual(['O Farol de Areia (2012)4', 'Maré Baixa (2015)2'])
}

/** Says when nothing has enough Notas for the highest rated. */
const notEnoughNotas = async (canvasElement: HTMLElement) => {
  const screen = within(canvasElement)
  const region = (name: string) => screen.getByRole('region', { name })
  const genres = region('Gêneros')
  await userEvent.click(screen.getByRole('radio', { name: 'Nota' }))
  await expect(
    within(genres).getByText('Ainda faltam filmes com Nota para esta lista.'),
  ).toBeTruthy()
  await expect(
    screen.getByText('4 filmes sem duração conhecida ficaram fora das horas.'),
  ).toBeTruthy()
}

/** Of a year: tiles, the streak, the days and the months. */
const calendarOfAYear = async (canvasElement: HTMLElement) => {
  const screen = within(canvasElement)
  const region = (name: string) => screen.getByRole('region', { name })
  const calendar = region('Calendário')
  const tile = (label: string) =>
    within(calendar).getByText(label).previousSibling?.textContent
  await expect(tile('semanas seguidas, a maior sequência')).toBe('3')
  await expect(tile('dias com 2 ou mais filmes')).toBe('5')
  await expect(tile('primeiras vezes')).toBe('16')
  await expect(tile('Reprise')).toBe('1')
  await expect(tile('lançados em 2025')).toBe('4')
  await expect(tile('lançados antes')).toBe('12')
  await expect(
    within(calendar).getByText(
      'A maior sequência de semanas com filme foi de 1 jan a 19 jan de 2025.',
    ),
  ).toBeTruthy()
  const table = (caption: string) =>
    within(calendar)
      .getByRole('table', { name: caption })
      .querySelectorAll('tbody tr')
  await expect(
    [...table('Filmes por dia em 2025')].map((r) => r.textContent),
  ).toEqual([
    '1 de jan.3',
    '4 de jan.2',
    '9 de jan.4',
    '15 de jan.5',
    '3 de fev.3',
  ])
  await expect(table('Filmes por mês')[0]?.textContent).toBe('jan.14')
  await expect(table('Filmes por mês')).toHaveLength(12)
  // No chart per week (#1428): the day heat says it.
  await expect(
    within(calendar).queryByRole('table', { name: 'Filmes por semana' }),
  ).toBeNull()
  await expect(
    [...table('Filmes por dia da semana')].map((r) => r.textContent),
  ).toEqual(['seg.3', 'ter.2', 'qua.4', 'qui.1', 'sex.2', 'sáb.3', 'dom.2'])
}

/** Of all time: years instead of months and days, no release tiles. */
const calendarOfAllTime = async (canvasElement: HTMLElement) => {
  const screen = within(canvasElement)
  const region = (name: string) => screen.getByRole('region', { name })
  const calendar = region('Calendário')
  await expect(
    [
      ...within(calendar)
        .getByRole('table', { name: 'Filmes por ano' })
        .querySelectorAll('tbody tr'),
    ].map((r) => r.textContent),
  ).toEqual(['202415', '202517'])
  await expect(
    within(calendar).queryByRole('table', { name: 'Filmes por mês' }),
  ).toBeNull()
  await expect(
    within(calendar).queryByRole('table', { name: 'Filmes por semana' }),
  ).toBeNull()
  await expect(within(calendar).queryByText('lançados antes')).toBeNull()
  await expect(
    within(calendar).getByText('Reprises').previousSibling?.textContent,
  ).toBe('4')
}

/** Gives the mean difference and the films most above and below. */
const againstImdb = async (canvasElement: HTMLElement) => {
  const screen = within(canvasElement)
  const region = (name: string) => screen.getByRole('region', { name })
  const crowd = region('Contra o IMDb')
  await expect(
    within(crowd).getByText(
      'Bruno dá em média 0,4 a mais que o IMDb; em 58% dos filmes, a nota de Bruno é maior.',
    ),
  ).toBeTruthy()
  const rows = (name: string) =>
    within(within(crowd).getByRole('list', { name }))
      .getAllByRole('listitem')
      .map((row) => row.textContent)
  await expect(rows('Mais acima do IMDb')).toEqual([
    'O Farol de Areia (2012)10 · IMDb 6,4 · +3,6',
    'Maré Baixa (2015)9 · IMDb 6,9 · +2,1',
  ])
  await expect(rows('Mais abaixo do IMDb')).toEqual([
    'Cidade de Vidro (2018)4 · IMDb 8,1 · −4,1',
    'Linha Cruzada (2021)5 · IMDb 7,6 · −2,6',
  ])
}

/** Says "n de N" for each list, prize and the top rated. */
const progress = async (canvasElement: HTMLElement) => {
  const screen = within(canvasElement)
  const region = (name: string) => screen.getByRole('region', { name })
  const progress = region('Progresso')
  const rows = (name: string) =>
    within(within(progress).getByRole('list', { name }))
      .getAllByRole('listitem')
      .map((row) => row.querySelector('summary')?.textContent)
  await expect(rows('Listas')).toEqual([
    'Criterion Collection41 de 1.480',
    'Competição de Cannes63 de 1.902',
    'As 250 maiores notas do IMDb57 de 250',
  ])
  await expect(rows('Ganhadores')).toEqual([
    'Oscar de melhor filme38 de 96',
    'Palma de Ouro12 de 71',
  ])
  await expect(rows('Séries de filmes')).toEqual([
    'Trilogia do Farol3 de 3 · completa',
    'Saga da Maré2 de 3 · falta Maré Cheia (2019)',
  ])
  await expect(
    within(progress).getByText(
      '34 filmes na lista agora. Dos 50 filmes que já estiveram nela, 16 foram vistos.',
    ),
  ).toBeTruthy()
}

/** In a year, counts the films seen in it. */
const progressOfAYear = async (canvasElement: HTMLElement) => {
  const screen = within(canvasElement)
  const region = (name: string) => screen.getByRole('region', { name })
  await expect(
    within(region('Progresso')).getByText(/16 foram vistos em 2025\./),
  ).toBeTruthy()
}

/** Opens on Sempre, then each year with Assistidas, the latest first. */
const tabsOfAllTime = async (canvasElement: HTMLElement) => {
  const screen = within(canvasElement)
  const tabs = () =>
    within(screen.getByRole('navigation', { name: 'Período' }))
      .getAllByRole('link')
      .map((a) => [
        a.textContent,
        a.getAttribute('href'),
        a.getAttribute('aria-current'),
      ])
  await expect(tabs()).toEqual([
    ['Sempre', '/pessoas/bruno/estatisticas', 'page'],
    ['2025', '/pessoas/bruno/estatisticas?ano=2025', null],
    ['2024', '/pessoas/bruno/estatisticas?ano=2024', null],
    ['2022', '/pessoas/bruno/estatisticas?ano=2022', null],
  ])
}

/** Marks the year shown and says it in the lead. */
const tabOfTheYear = async (canvasElement: HTMLElement) => {
  const screen = within(canvasElement)
  const tabs = () =>
    within(screen.getByRole('navigation', { name: 'Período' }))
      .getAllByRole('link')
      .map((a) => [
        a.textContent,
        a.getAttribute('href'),
        a.getAttribute('aria-current'),
      ])
  await expect(tabs()[1]).toEqual([
    '2025',
    '/pessoas/bruno/estatisticas?ano=2025',
    'page',
  ])
  await expect(screen.getByText(/Os filmes que você viu, em 2025/)).toBeTruthy()
}

/** Keeps the tabs on a year without films, and says so. */
const tabsOnAnEmptyYear = async (canvasElement: HTMLElement) => {
  const screen = within(canvasElement)
  const tabs = () =>
    within(screen.getByRole('navigation', { name: 'Período' }))
      .getAllByRole('link')
      .map((a) => [
        a.textContent,
        a.getAttribute('href'),
        a.getAttribute('aria-current'),
      ])
  await expect(tabs().map(([label]) => label)).toEqual([
    'Sempre',
    '2025',
    '2024',
    '2022',
  ])
  await expect(
    screen.getByText('Bruno não tem nenhum filme visto com data em 2023.'),
  ).toBeTruthy()
  await expect(screen.queryByRole('link', { name: 'Importar' })).toBeNull()
}

/** Speaks to her on her own page, and leads to the import with nothing seen. */
const ownEmptyPage = async (canvasElement: HTMLElement) => {
  const screen = within(canvasElement)
  await expect(
    screen.getByRole('heading', { level: 1, name: 'Suas estatísticas' }),
  ).toBeTruthy()
  await expect(
    screen.getByRole('link', { name: 'Você' }).getAttribute('href'),
  ).toBe('/voce')
  await expect(
    screen.getByText(/Você ainda não tem nenhum filme visto/),
  ).toBeTruthy()
  await expect(
    screen.getByRole('link', { name: 'Importar' }).getAttribute('href'),
  ).toBe('/meu-gosto/importar')
  await expect(screen.queryByRole('region', { name: 'Notas' })).toBeNull()
}

/** Says so when the engine cannot run. */
const unavailable = async (canvasElement: HTMLElement) => {
  const screen = within(canvasElement)
  await expect(
    screen.getByText(/Não deu para ler as estatísticas agora/),
  ).toBeTruthy()
}

/** Has no tabs without an Assistida with a date. */
const noTabs = async (canvasElement: HTMLElement) => {
  const screen = within(canvasElement)
  await expect(screen.queryByRole('navigation', { name: 'Período' })).toBeNull()
}

/** Is left out without an Assistida with a date. */
const noCalendar = async (canvasElement: HTMLElement) => {
  const screen = within(canvasElement)
  await expect(screen.queryByRole('region', { name: 'Calendário' })).toBeNull()
}

/** Is left out without a rated film that IMDb rates. */
const noImdb = async (canvasElement: HTMLElement) => {
  const screen = within(canvasElement)
  await expect(
    screen.queryByRole('region', { name: 'Contra o IMDb' }),
  ).toBeNull()
}

/** Is left out with nothing to count. */
const noProgress = async (canvasElement: HTMLElement) => {
  const screen = within(canvasElement)
  await expect(screen.queryByRole('region', { name: 'Progresso' })).toBeNull()
}

/** Counts her shows apart, all time, by year. */
const showsApart = async (canvasElement: HTMLElement) => {
  const screen = within(canvasElement)
  const region = (name: string) => screen.getAllByRole('region', { name })[0]!
  const tile = (value: string) =>
    screen.getAllByText(value).map((node) => node.nextSibling?.textContent)
  for (const [value, label] of [
    ['3', 'séries'],
    ['64', 'episódios'],
    ['49', 'horas de episódios'],
    ['1', 'terminada'],
  ])
    await expect(tile(value)).toContain(label)
  await expect(
    screen.getByText(
      '3 séries começadas com data. 2 episódios sem duração conhecida ficaram fora das horas.',
    ),
  ).toBeTruthy()
  await expect(
    within(region('Episódios por ano')).getByRole('table').textContent,
  ).toContain('2024')
  await expect(
    within(region('Séries mais vistas'))
      .getAllByRole('listitem')
      .map((row) => row.textContent),
  ).toContain('Vila Serena (2019–2022)40')
  await expect(
    within(region('Terminadas')).getByText('Vila Serena'),
  ).toBeTruthy()
  await expect(
    within(region('Terminadas')).getByText('terminou em 2 mar 2025'),
  ).toBeTruthy()
  await expect(region('Criadores')).toBeTruthy()
  await expect(region('Gêneros das séries')).toBeTruthy()
  await expect(screen.queryByRole('region', { name: 'Gêneros' })).toBeNull()
}

/** Puts films and shows together under "Tudo". */
const filmsAndShowsTogether = async (canvasElement: HTMLElement) => {
  const screen = within(canvasElement)
  const region = (name: string) => screen.getAllByRole('region', { name })[0]!
  await expect(screen.getByText('horas no total')).toBeTruthy()
  await expect(region('Gêneros')).toBeTruthy()
  await expect(region('Séries mais vistas')).toBeTruthy()
  await expect(
    screen.getByRole('heading', { level: 2, name: 'Séries' }),
  ).toBeTruthy()
}

export const Full: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await tilesNotasAndDecades(canvasElement)
    await tabsOfAllTime(canvasElement)
    await calendarOfAllTime(canvasElement)
    await againstImdb(canvasElement)
    await progress(canvasElement)
    await rankingTurns(canvasElement)
    // All time leads to the latest Retrospectiva on offer (#927).
    await expect(
      canvas.getByRole('link', { name: /^Retrospectiva de/ }),
    ).toHaveAttribute('href', '/pessoas/bruno/retrospectiva/2025')
    await expect(canvas.getByText('412')).toBeVisible()
    const genres = within(canvas.getByRole('region', { name: 'Gêneros' }))
    await userEvent.click(canvas.getByRole('radio', { name: 'Nota' }))
    await expect(genres.getByText('Documentário')).toBeVisible()
  },
}

const LATER = { mystery: { anything: 1 } }

/** A section the page does not know yet is skipped. */
export const WithASectionFromLater: Story = {
  args: {
    page: {
      ...FULL,
      stats: { ...FULL.stats, ...LATER },
    },
  },
  play: ({ canvasElement }) => crewAndUnknownSections(canvasElement),
}

export const AYear: Story = {
  args: { page: YEAR },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await calendarOfAYear(canvasElement)
    await progressOfAYear(canvasElement)
    await expect(
      canvas.getByRole('link', { name: 'Retrospectiva de 2025 →' }),
    ).toHaveAttribute('href', '/pessoas/bruno/retrospectiva/2025')
  },
}

/** Her own year: its tab marked, and the lead says it. */
export const OwnYear: Story = {
  args: { own: true, page: YEAR },
  play: ({ canvasElement }) => tabOfTheYear(canvasElement),
}

/** 2022 has no Retrospectiva on offer: its page says when it opens, so
 * the link goes there all the same (#927). */
export const AnEarlierYear: Story = {
  args: { page: { ...YEAR, stats: { ...YEAR.stats, period: { year: 2022 } } } },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByRole('link', { name: /^Retrospectiva de/ }),
    ).toHaveAttribute('href', '/pessoas/bruno/retrospectiva/2022')
  },
}

export const AYearWithoutFilms: Story = {
  args: { page: EMPTY_YEAR },
  play: ({ canvasElement }) => tabsOnAnEmptyYear(canvasElement),
}

export const FewNotas: Story = {
  args: { slug: 'quim', page: FEW },
  play: async ({ canvasElement }) => {
    await noTabs(canvasElement)
    await noCalendar(canvasElement)
    await noImdb(canvasElement)
    await noProgress(canvasElement)
    await notEnoughNotas(canvasElement)
  },
}

export const Empty: Story = {
  args: { slug: 'iara', own: true, page: EMPTY },
  play: ({ canvasElement }) => ownEmptyPage(canvasElement),
}

export const Own: Story = { args: { own: true } }

export const Unavailable: Story = {
  args: { page: null },
  play: ({ canvasElement }) => unavailable(canvasElement),
}

export const Shows: Story = {
  args: { page: WITH_SHOWS, kind: 'shows' },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const kinds = within(
      canvas.getByRole('navigation', { name: 'O que contar' }),
    )
    await expect(kinds.getByRole('link', { name: 'Séries' })).toHaveAttribute(
      'aria-current',
      'page',
    )
    await expect(
      canvas.getByRole('region', { name: 'Séries mais vistas' }),
    ).toBeVisible()
    await showsApart(canvasElement)
  },
}

/** A year of shows: the switch keeps the year (#629). */
export const AYearOfShows: Story = {
  args: {
    page: {
      ...YEAR,
      stats: withTabs({ ...YEAR.stats, shows: BRUNO_SHOWS_2025 }),
    },
    kind: 'shows',
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(
      canvas.getByRole('link', { name: 'Séries' }).getAttribute('href'),
    ).toContain('ano=')
    await expect(canvas.getByText('1 série começada em 2025.')).toBeVisible()
  },
}

/** "Séries" with no episode seen says so. */
export const OwnWithoutShows: Story = {
  args: { own: true, kind: 'shows' },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByText(/^Você não tem nenhum episódio visto\. /),
    ).toBeVisible()
  },
}

/** "Tudo" with only shows: the hours together and the shows' parts. */
export const OnlyShowsUnderAll: Story = {
  args: { slug: 'lia', page: ONLY_SHOWS, kind: 'all' },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(canvas.getByText('horas no total')).toBeVisible()
    await expect(
      canvas.getAllByRole('region', { name: 'Séries mais vistas' })[0],
    ).toBeVisible()
  },
}

/** "Tudo" with nothing seen: no total, no Séries part. */
export const EmptyUnderAll: Story = {
  args: { page: EMPTY, kind: 'all' },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(canvas.queryByText('horas no total')).toBeNull()
    await expect(
      canvas.queryByRole('heading', { level: 2, name: 'Séries' }),
    ).toBeNull()
  },
}

export const FilmsAndShows: Story = {
  args: { page: WITH_SHOWS, kind: 'all' },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(canvas.getByText('879')).toBeVisible()
    await filmsAndShowsTogether(canvasElement)
  },
}

export const OnlyShows: Story = {
  args: { slug: 'lia', page: ONLY_SHOWS },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(canvas.getByRole('link', { name: 'Séries' })).toHaveAttribute(
      'href',
      '/pessoas/lia/estatisticas?tipo=series',
    )
  },
}

/** A heavy rater's year (#1289): the lists where every count is 1 are left
 * out, and a long one shows its first five and "Ver todos". */
export const HeavyRaterYear: Story = {
  args: { page: HEAVY_YEAR },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(canvas.queryByRole('region', { name: 'Países' })).toBeNull()
    await expect(canvas.queryByRole('region', { name: 'Diretores' })).toBeNull()
    const genres = within(canvas.getByRole('region', { name: 'Gêneros' }))
    const shown = () =>
      genres
        .getAllByRole('listitem')
        .filter((row) => row.checkVisibility())
        .map((row) => row.querySelector('summary')?.textContent)
    await expect(shown()).toEqual([
      'Drama7',
      'Suspense4',
      'Comédia3',
      'Romance3',
      'Crime2',
    ])
    await userEvent.click(genres.getByText('Ver todos os 8'))
    await expect(shown()).toHaveLength(8)
  },
}
