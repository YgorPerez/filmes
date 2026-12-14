// A Pessoa's Retrospectiva (#624): a full year, a thin one, an empty one,
// her own, the engine out, her Séries de TV of the year (#629), and a year
// not offered yet (#927).
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, within } from 'storybook/test'
import { YearInReviewScreen } from './year-in-review'
import {
  EMPTY_REVIEW,
  FULL_YEAR,
  SHOWS_ONLY_YEAR,
  THIN_YEAR,
} from './year-in-review.fixture'
import { BRUNO_SHOWS_2025 } from './stats.fixture'

const meta = {
  component: YearInReviewScreen,
  parameters: { layout: 'fullscreen', axe: true },
  args: { slug: 'bruno', own: false, year: 2025, page: FULL_YEAR },
} satisfies Meta<typeof YearInReviewScreen>

export default meta

type Story = StoryObj<typeof meta>

/** Tells the first and the last film, and each milestone, with the day. */
const firstLastAndMarks = async (canvasElement: HTMLElement) => {
  const screen = within(canvasElement)
  const region = (name: string) => screen.getByRole('region', { name })
  await expect(region('O primeiro do ano').textContent).toContain(
    'Pequenos Milagres (2019)1 jan',
  )
  await expect(region('O último do ano').textContent).toContain(
    'Café Amargo (2022)30 dez',
  )
  const marks = within(region('Marcos'))
    .getAllByRole('listitem')
    .map((li) => li.textContent)
  await expect(marks).toEqual([
    expect.stringContaining('50º filme do anoO Farol de Areia'),
    expect.stringContaining('100º filme do anoDeserto Branco'),
  ])
}

/** Ranks her top 5 with the Nota. */
const topFive = async (canvasElement: HTMLElement) => {
  const screen = within(canvasElement)
  const region = (name: string) => screen.getByRole('region', { name })
  const top = within(region('As maiores Notas'))
    .getAllByRole('listitem')
    .map((li) => li.textContent)
  await expect(top).toHaveLength(5)
  await expect(top[0]).toContain('1Pequenos Milagres (2019)10 de 10')
}

/** Names who appeared most, the year in numbers and her Sessions. */
const whoNumbersAndSessions = async (canvasElement: HTMLElement) => {
  const screen = within(canvasElement)
  const region = (name: string) => screen.getByRole('region', { name })
  const people = region('Quem mais apareceu')
  await expect(people.textContent).toContain('DiretorHelena Prado6 filmes')
  await expect(people.textContent).toContain(
    'ElencoFernanda Montenegro4 filmes',
  )
  const numbers = region('O ano em números').textContent
  await expect(numbers).toContain('112 filmes pela primeira vez e 8 Reprises.')
  await expect(numbers).toContain(
    '14 filmes lançados em 2025 e 98 filmes mais antigos.',
  )
  await expect(numbers).toContain(
    'A maior sequência: 23 semanas seguidas com filme, de 3 mar a 9 ago.',
  )
  const sessions = region('Sessões').textContent
  await expect(sessions).toContain('7 Sessões no ano.')
  await expect(sessions).toContain('O Filme escolhido de que mais gostou')
  await expect(sessions).toContain('10 de 10 · 20 jun 2025')
}

/** Tells a thin year without the chapters it has nothing for. */
const thinYear = async (canvasElement: HTMLElement) => {
  const screen = within(canvasElement)
  const region = (name: string) => screen.getByRole('region', { name })
  await expect(screen.queryByRole('region', { name: 'Marcos' })).toBeNull()
  await expect(
    screen.queryByRole('region', { name: 'As maiores Notas' }),
  ).toBeNull()
  await expect(
    screen.queryByRole('region', { name: 'Quem mais apareceu' }),
  ).toBeNull()
  await expect(region('Sessões').textContent).toContain(
    'Nenhuma Sessão no ano.',
  )
  await expect(region('O ano em números').textContent).toContain(
    'A maior sequência: 1 semana com filme (8 fev).',
  )
}

/** Opens with her name, the year and the numbers. */
const nameAndNumbers = async (canvasElement: HTMLElement) => {
  const screen = within(canvasElement)
  await expect(
    screen.getByRole('heading', {
      level: 1,
      name: 'Retrospectiva de 2025 de Bruno',
    }),
  ).toBeTruthy()
  await expect(
    screen.getByRole('link', { name: 'Estatísticas' }).getAttribute('href'),
  ).toBe('/pessoas/bruno/estatisticas')
  for (const [value, label] of [
    ['112', 'filmes'],
    ['221', 'horas'],
    ['120', 'vezes, com as Reprises'],
  ])
    await expect(screen.getByText(value).nextSibling?.textContent).toBe(label)
  await expect(
    screen.getByText('2 filmes sem duração conhecida ficaram fora das horas.'),
  ).toBeTruthy()
}

export const FullYear: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await nameAndNumbers(canvasElement)
    await firstLastAndMarks(canvasElement)
    await topFive(canvasElement)
    await whoNumbersAndSessions(canvasElement)
    const marks = within(canvas.getByRole('region', { name: 'Marcos' }))
    await expect(marks.getByText('100º filme do ano')).toBeVisible()
  },
}

/** A Filme escolhido she gave a Relato: "gostou", with the day. */
export const LikedByRelato: Story = {
  args: {
    page: {
      ...FULL_YEAR,
      review: {
        ...FULL_YEAR.review,
        favouriteChoice: {
          ...FULL_YEAR.review.favouriteChoice!,
          rating: null,
          reaction: 'liked',
        },
      },
    },
  },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByRole('region', { name: 'Sessões' }),
    ).toHaveTextContent('gostou · 20 jun 2025')
  },
}

export const ThinYear: Story = {
  args: { slug: 'quim', page: THIN_YEAR },
  play: ({ canvasElement }) => thinYear(canvasElement),
}

export const Empty: Story = { args: { slug: 'iara', page: EMPTY_REVIEW } }

/** Her own year without dated films: hers, and empty. */
export const OwnEmpty: Story = {
  args: { own: true, page: EMPTY_REVIEW },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(
      canvas.getByRole('heading', {
        level: 1,
        name: 'Sua Retrospectiva de 2025',
      }),
    ).toBeVisible()
    await expect(
      canvas.getByText(/Nenhum filme com data de quando você viu em 2025/),
    ).toBeVisible()
  },
}

export const Own: Story = { args: { own: true } }

export const Unavailable: Story = {
  args: { page: null },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByText(
        'Não deu para ler a Retrospectiva agora. Tente de novo daqui a pouco.',
      ),
    ).toBeVisible()
  },
}

export const Shows: Story = {
  args: { kind: 'shows' },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const shows = within(canvas.getByRole('region', { name: 'Séries do ano' }))
    await expect(shows.getByText('22 episódios de 2 séries.')).toBeVisible()
  },
}

/** Under "Tudo", her shows come after the films (#629). */
export const FilmsAndShows: Story = {
  args: {
    slug: 'lia',
    kind: 'all',
    page: {
      ...FULL_YEAR,
      review: { ...FULL_YEAR.review, shows: BRUNO_SHOWS_2025 },
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(canvas.getByRole('region', { name: 'Sessões' })).toBeVisible()
    await expect(
      within(canvas.getByRole('region', { name: 'Séries do ano' })).getByText(
        '22 episódios de 2 séries.',
      ),
    ).toBeVisible()
  },
}

/** Her shows of the year, alone under "Séries" (#629). */
export const OnlyShows: Story = {
  args: { slug: 'lia', page: SHOWS_ONLY_YEAR, kind: 'shows' },
  play: async ({ canvasElement }) => {
    const chapter = within(
      within(canvasElement).getByRole('region', { name: 'Séries do ano' }),
    )
    for (const line of [
      '22 episódios de 2 séries.',
      '17 horas de episódios.',
      '1 série começada no ano.',
      'Vila Serena (2019–2022)',
      '12 episódios',
      'Terminou',
    ])
      await expect(chapter.getByText(line)).toBeVisible()
  },
}

/** A year without shows, hers or another's. */
export const NoShowsOwn: Story = {
  args: { slug: 'lia', own: true, page: EMPTY_REVIEW, kind: 'shows' },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByText(
        'Nenhum episódio com data de quando você viu em 2025.',
      ),
    ).toBeVisible()
  },
}

export const NoShows: Story = {
  args: { slug: 'lia', page: EMPTY_REVIEW, kind: 'shows' },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByText(
        'Nenhum episódio com data de quando Iara viu em 2025.',
      ),
    ).toBeVisible()
  },
}

export const OnlyShowsAsFilms: Story = {
  args: { slug: 'lia', page: SHOWS_ONLY_YEAR },
}

export const NotOfferedYet: Story = {
  args: { own: true, year: 2026, page: { name: 'Bruno', soon: true } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(
      canvas.getByRole('heading', { name: 'Ainda pouco em 2026' }),
    ).toBeVisible()
    await expect(
      canvas
        .getByRole('link', { name: 'Ver as Estatísticas de 2026 →' })
        .getAttribute('href'),
    ).toContain('/pessoas/bruno/estatisticas')
  },
}
