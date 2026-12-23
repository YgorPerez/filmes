import type { ReactNode } from 'react'
import { ThemeFrame } from './theme-frame'
import type { FilterGroup } from './filter-sheet'
import type { FilterState } from './filter-state'

// The Storybook decorators of the design system's frame (#986), apart from `ThemeFrame`, so each file exports
// components or the rest, not both.

/** The Storybook decorator that puts a story in the dark frame. */
export const dark = (Story: () => ReactNode) => (
  <ThemeFrame theme="dark">
    <Story />
  </ThemeFrame>
)

/** The same, in the light frame. */
export const light = (Story: () => ReactNode) => (
  <ThemeFrame theme="light">
    <Story />
  </ThemeFrame>
)

// Sample films for the design system's previews (#986): real titles with their year, length and genres, and a Nota
// prevista made up for the preview. No poster: the previews show the poster-less card, and the screens bring the
// TMDB's.

export type SampleFilm = {
  id: string
  title: string
  year: number
  runtime: string
  genres: readonly string[]
  country: string
  predicted: number
}

export const SAMPLE_FILMS: readonly SampleFilm[] = [
  {
    id: 'tt0317248',
    title: 'Cidade de Deus',
    year: 2002,
    runtime: '2h 10',
    genres: ['Crime', 'Drama'],
    country: 'Brasil',
    predicted: 8.7,
  },
  {
    id: 'tt0140888',
    title: 'Central do Brasil',
    year: 1998,
    runtime: '1h 53',
    genres: ['Drama'],
    country: 'Brasil',
    predicted: 8.4,
  },
  {
    id: 'tt14961016',
    title: 'Ainda Estou Aqui',
    year: 2024,
    runtime: '2h 17',
    genres: ['Drama', 'História'],
    country: 'Brasil',
    predicted: 8.9,
  },
  {
    id: 'tt0111161',
    title: 'Um Sonho de Liberdade',
    year: 1994,
    runtime: '2h 22',
    genres: ['Drama'],
    country: 'EUA',
    predicted: 8.1,
  },
  {
    id: 'tt6751668',
    title: 'Parasita',
    year: 2019,
    runtime: '2h 12',
    genres: ['Comédia', 'Drama', 'Suspense'],
    country: 'Coreia do Sul',
    predicted: 8.6,
  },
  {
    id: 'tt0245429',
    title: 'A Viagem de Chihiro',
    year: 2001,
    runtime: '2h 05',
    genres: ['Animação', 'Fantasia'],
    country: 'Japão',
    predicted: 8.8,
  },
  {
    id: 'tt0081505',
    title: 'O Iluminado',
    year: 1980,
    runtime: '2h 26',
    genres: ['Terror', 'Drama'],
    country: 'EUA',
    predicted: 7.2,
  },
  {
    id: 'tt0211915',
    title: 'O Fabuloso Destino de Amélie Poulain',
    year: 2001,
    runtime: '2h 02',
    genres: ['Comédia', 'Romance'],
    country: 'França',
    predicted: 8.0,
  },
  {
    id: 'tt0118799',
    title: 'A Vida é Bela',
    year: 1997,
    runtime: '1h 56',
    genres: ['Comédia', 'Drama'],
    country: 'Itália',
    predicted: 8.3,
  },
  {
    id: 'tt1375666',
    title: 'A Origem',
    year: 2010,
    runtime: '2h 28',
    genres: ['Ação', 'Ficção científica'],
    country: 'EUA',
    predicted: 7.9,
  },
  {
    id: 'tt0266543',
    title: 'Procurando Nemo',
    year: 2003,
    runtime: '1h 40',
    genres: ['Animação', 'Comédia'],
    country: 'EUA',
    predicted: 7.6,
  },
  {
    id: 'tt5052448',
    title: 'Corra!',
    year: 2017,
    runtime: '1h 44',
    genres: ['Terror', 'Suspense'],
    country: 'EUA',
    predicted: 7.4,
  },
  {
    id: 'tt0338013',
    title: 'Brilho Eterno de uma Mente sem Lembranças',
    year: 2004,
    runtime: '1h 48',
    genres: ['Drama', 'Romance', 'Ficção científica'],
    country: 'EUA',
    predicted: 8.5,
  },
  {
    id: 'tt0056592',
    title: 'O Pagador de Promessas',
    year: 1962,
    runtime: '1h 38',
    genres: ['Drama'],
    country: 'Brasil',
    predicted: 7.8,
  },
  {
    id: 'tt0482571',
    title: 'O Grande Truque',
    year: 2006,
    runtime: '2h 10',
    genres: ['Drama', 'Mistério', 'Suspense'],
    country: 'EUA',
    predicted: 8.2,
  },
]

const GENRES = [...new Set(SAMPLE_FILMS.flatMap((f) => f.genres))].sort()
const COUNTRIES = [...new Set(SAMPLE_FILMS.map((f) => f.country))].sort()
const DECADES = [
  ...new Set(SAMPLE_FILMS.map((f) => `${Math.floor(f.year / 10) * 10}`)),
].sort()

const decadeOf = (f: SampleFilm) => `${Math.floor(f.year / 10) * 10}`

/** The preview's filter groups. */
export const SAMPLE_GROUPS: readonly FilterGroup[] = [
  {
    id: 'genre',
    title: 'Gênero',
    main: true,
    options: GENRES.map((g) => ({
      value: g,
      label: g,
    })),
  },
  {
    id: 'decade',
    title: 'Década',
    main: true,
    options: DECADES.map((d) => ({ value: d, label: `Anos ${d}` })),
  },
  {
    id: 'country',
    title: 'País',
    options: COUNTRIES.map((c) => ({ value: c, label: c })),
  },
]

const valuesOf = (f: SampleFilm, group: string): readonly string[] =>
  group === 'genre'
    ? f.genres
    : group === 'decade'
      ? [decadeOf(f)]
      : [f.country]

/** The films the filters leave: in each group, one of the included values
 * (when any), and none of the excluded. */
export function filterSample(filters: FilterState): SampleFilm[] {
  return SAMPLE_FILMS.filter((film) =>
    Object.entries(filters).every(([group, values]) => {
      const has = new Set(valuesOf(film, group))
      const entries = Object.entries(values)
      const included = entries
        .filter(([, s]) => s === 'include')
        .map(([v]) => v)
      const excluded = entries
        .filter(([, s]) => s === 'exclude')
        .map(([v]) => v)
      return (
        (included.length === 0 || included.some((v) => has.has(v))) &&
        !excluded.some((v) => has.has(v))
      )
    }),
  )
}

/** A value's name, as the sheet shows it. */
export function sampleLabel(group: string, value: string): string {
  return (
    SAMPLE_GROUPS.find((g) => g.id === group)?.options.find(
      (o) => o.value === value,
    )?.label ?? value
  )
}
