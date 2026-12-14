// Estatísticas for the stories and the tests of the page (#620): a Pessoa
// with many films, one with few Notas, and one with nothing seen.

import type { PersonStats, StatsItem, StatsRanking } from '@filmes/engine'
import type { StatsPage } from '#/platform/stats'

const item = (
  label: string,
  films: number,
  mean: number | null,
  rated = films,
): StatsItem => ({
  key: label,
  label,
  films,
  rated: mean === null ? 0 : rated,
  mean,
  titles: [
    { filmId: 'tt0000001', title: 'O Farol de Areia', year: 2012, rating: 9 },
  ],
})

const ranking = (
  watched: readonly StatsItem[],
  rated: readonly StatsItem[] = [],
): StatsRanking => ({ mostWatched: watched, highestRated: rated })

const EMPTY_RANKING = ranking([])

const FAROL = {
  filmId: 'tt0000001',
  title: 'O Farol de Areia',
  year: 2012,
  rating: 9,
}
const MARE = { filmId: 'tt0000002', title: 'Maré Baixa', year: 2015, rating: 7 }

/** `n` films behind a bar, the most recently watched first: O Farol de
 * Areia, Maré Baixa, then numbered ones. */
const barFilms = (n: number) =>
  Array.from({ length: n }, (_, i) =>
    i === 0
      ? FAROL
      : i === 1
        ? MARE
        : {
            filmId: `tt01000${String(i).padStart(2, '0')}`,
            title: `Filme ${i + 1}`,
            year: 2000 + i,
            rating: null,
          },
  )

/** The films behind each bar of a calendar (#1724): one per viewing, all
 * of them, so a busy month lists more than `[stats] max_films`. */
const calendarTitles = (
  months: PersonStats['calendar']['months'],
  weekdays: PersonStats['calendar']['weekdays'],
): PersonStats['calendar']['titles'] => {
  const years = new Map<string, number>()
  for (const { month, viewings } of months)
    years.set(month.slice(0, 4), (years.get(month.slice(0, 4)) ?? 0) + viewings)
  return {
    years: Object.fromEntries(
      [...years]
        .filter(([, n]) => n > 0)
        .map(([year, n]) => [year, barFilms(n)]),
    ),
    months: Object.fromEntries(
      months
        .filter((m) => m.viewings > 0)
        .map((m) => [m.month, barFilms(m.viewings)]),
    ),
    weekdays: weekdays.map((n) => barFilms(n)),
  }
}

const CALENDAR: PersonStats['calendar'] = {
  months: [],
  weeks: [],
  weekdays: [],
  days: [],
  busyDays: 0,
  streak: null,
  repeats: { first: 0, repeats: 0 },
  released: null,
  years: [],
  titles: { years: {}, months: {}, weekdays: [] },
}

const CROWD: PersonStats['crowd'] = {
  count: 0,
  mean: null,
  shareAbove: null,
  mostAbove: [],
  mostBelow: [],
}

const EMPTY_CREW: PersonStats['crew'] = {
  directors: EMPTY_RANKING,
  cast: EMPTY_RANKING,
  writers: EMPTY_RANKING,
  cinematographers: EMPTY_RANKING,
  producers: EMPTY_RANKING,
  composers: EMPTY_RANKING,
  studios: EMPTY_RANKING,
}

export const NO_SHOWS: PersonStats['shows'] = {
  shows: 0,
  episodes: 0,
  minutes: 0,
  withoutDuration: 0,
  started: 0,
  finished: [],
  months: [],
  years: [],
  mostWatched: [],
  creators: EMPTY_RANKING,
  genres: EMPTY_RANKING,
}

/** Her stats with the tabs the engine gives them: the years of her films
 * and episodes, and whether she has a show. */
export const withTabs = (stats: Omit<PersonStats, 'tabs'>): PersonStats => ({
  ...stats,
  tabs: {
    years: [
      ...new Set([
        ...stats.calendar.years,
        ...stats.shows.years.map((y) => y.year),
      ]),
    ].toSorted((a, b) => a - b),
    shows:
      stats.shows.shows > 0 ||
      stats.shows.episodes > 0 ||
      stats.shows.years.length > 0,
  },
})

const NOTHING: PersonStats = withTabs({
  person: 'iara',
  period: 'all',
  list: null,
  kind: 'all',
  totals: {
    films: 0,
    minutes: 0,
    withoutDuration: 0,
    directors: 0,
    countries: 0,
  },
  ratings: { count: 0, mean: null, buckets: [], showRatings: 0 },
  decades: [],
  calendar: CALENDAR,
  genres: EMPTY_RANKING,
  countries: EMPTY_RANKING,
  languages: EMPTY_RANKING,
  crew: EMPTY_CREW,
  mostWatchedFilms: [],
  crowd: CROWD,
  themes: { tags: EMPTY_RANKING, moods: EMPTY_RANKING },
  shows: NO_SHOWS,
  progress: {
    lists: [],
    awards: [],
    topRated: { seen: 0, total: 0, titles: [] },
    series: { complete: [], almostComplete: [] },
    watchlist: { current: 0, listed: 0, seen: 0, titles: [] },
    filmLists: [],
  },
})

const buckets = (counts: readonly number[]) =>
  counts.map((count, i) => ({ rating: i + 1, count }))

const crowdFilm = (
  title: string,
  year: number,
  rating: number,
  imdb: number,
): PersonStats['crowd']['mostAbove'][number] => ({
  film: `tt-${title}`,
  title,
  year,
  rating,
  imdb,
  difference: Math.round((rating - imdb) * 10) / 10,
})

const BRUNO_CROWD: PersonStats['crowd'] = {
  count: 280,
  mean: 0.42,
  shareAbove: 0.58,
  mostAbove: [
    crowdFilm('O Farol de Areia', 2012, 10, 6.4),
    crowdFilm('Maré Baixa', 2015, 9, 6.9),
  ],
  mostBelow: [
    crowdFilm('Cidade de Vidro', 2018, 4, 8.1),
    crowdFilm('Linha Cruzada', 2021, 5, 7.6),
  ],
}

const PROGRESS_TITLES = [
  { filmId: 'tt0000003', title: 'Maré Cheia', year: 2019, seen: false },
  { filmId: 'tt0000001', title: 'O Farol de Areia', year: 2012, seen: true },
]

const BRUNO_PROGRESS: PersonStats['progress'] = {
  lists: [
    {
      key: 'Q1204187',
      label: 'na Criterion Collection',
      seen: 41,
      total: 1480,
      titles: PROGRESS_TITLES,
    },
    {
      key: 'Q42369',
      label: 'na competição de Cannes',
      seen: 63,
      total: 1902,
      titles: PROGRESS_TITLES,
    },
  ],
  awards: [
    {
      key: 'Q102427',
      label: 'Oscar de melhor filme',
      seen: 38,
      total: 96,
      titles: PROGRESS_TITLES,
    },
    {
      key: 'Q179808',
      label: 'Palma de Ouro',
      seen: 12,
      total: 71,
      titles: PROGRESS_TITLES,
    },
  ],
  topRated: { seen: 57, total: 250, titles: PROGRESS_TITLES },
  series: {
    complete: [
      {
        key: 'Q1',
        label: 'Trilogia do Farol',
        seen: 3,
        total: 3,
        titles: PROGRESS_TITLES.slice(1),
      },
    ],
    almostComplete: [
      {
        key: 'Q2',
        label: 'Saga da Maré',
        seen: 2,
        total: 3,
        titles: PROGRESS_TITLES,
        missing: { filmId: 'tt0000003', title: 'Maré Cheia', year: 2019 },
      },
    ],
  },
  watchlist: { current: 34, listed: 50, seen: 16, titles: PROGRESS_TITLES },
  filmLists: [
    {
      id: 'a1b2c3d4e5',
      title: 'Brasileiros que eu amo',
      owner: 'bruno',
      ownerName: 'Bruno',
      seen: 18,
      total: 24,
      titles: PROGRESS_TITLES,
    },
    {
      id: 'f6e5d4c3b2',
      title: 'Noites de chuva',
      owner: 'iara',
      ownerName: 'Iara',
      seen: 3,
      total: 12,
      titles: PROGRESS_TITLES,
    },
  ],
}

/** Bruno's Assistidas: four years, the last one busy. */
const BRUNO_MONTHS = [
  { month: '2024-11', viewings: 6 },
  { month: '2024-12', viewings: 9 },
  { month: '2025-01', viewings: 14 },
  { month: '2025-02', viewings: 3 },
]
const BRUNO_CALENDAR: PersonStats['calendar'] = {
  months: BRUNO_MONTHS,
  weeks: [
    { week: '2024-W48', viewings: 2 },
    { week: '2025-W01', viewings: 5 },
  ],
  weekdays: [3, 2, 4, 1, 6, 9, 7],
  days: [],
  busyDays: 8,
  streak: { weeks: 11, start: '2024-11-04', end: '2025-01-19' },
  repeats: { first: 28, repeats: 4 },
  released: null,
  years: [2022, 2024, 2025],
  titles: calendarTitles(BRUNO_MONTHS, [3, 2, 4, 1, 6, 9, 7]),
}

/** Bruno: hundreds of films, Notas all over, every ranking filled. */
export const FULL: StatsPage = {
  name: 'Bruno',
  reviewYears: [2025, 2024],
  stats: withTabs({
    ...NOTHING,
    person: 'bruno',
    calendar: BRUNO_CALENDAR,
    crowd: BRUNO_CROWD,
    progress: BRUNO_PROGRESS,
    totals: {
      films: 412,
      minutes: 49_830,
      withoutDuration: 3,
      directors: 251,
      countries: 38,
    },
    ratings: {
      count: 318,
      mean: 7.24,
      buckets: buckets([2, 4, 9, 14, 30, 48, 71, 80, 42, 18]),
      showRatings: 1,
    },
    decades: [
      { decade: 1950, films: 6, rated: 4, mean: 8.5, titles: [] },
      { decade: 1970, films: 21, rated: 15, mean: 8.1, titles: [] },
      { decade: 1990, films: 74, rated: 60, mean: 7.6, titles: [] },
      { decade: 2000, films: 120, rated: 98, mean: 7.1, titles: [] },
      {
        decade: 2010,
        films: 141,
        rated: 102,
        mean: 7.0,
        titles: item('Drama', 1, 9).titles,
      },
      { decade: 2020, films: 50, rated: 39, mean: 6.9, titles: [] },
    ],
    genres: ranking(
      [
        item('Drama', 260, 7.4),
        item('Comédia', 98, 6.8),
        item('Suspense', 64, 7.1),
      ],
      [item('Documentário', 12, 8.6), item('Drama', 260, 7.4)],
    ),
    countries: ranking(
      [item('Brasil', 90, 7.5), item('Estados Unidos', 180, 7)],
      [item('Japão', 14, 8.2)],
    ),
    languages: ranking(
      [item('português', 92, 7.5)],
      [item('japonês', 13, 8.1)],
    ),
    crew: {
      ...EMPTY_CREW,
      directors: ranking(
        [item('Helena Prado', 7, 8.9), item('Akira Kurosawa', 5, 9.2)],
        [item('Akira Kurosawa', 5, 9.2), item('Helena Prado', 7, 8.9)],
      ),
      cast: ranking([item('Fernanda Montenegro', 6, 8.4)]),
    },
    themes: {
      tags: ranking([item('lugar pequeno', 40, 7.8)]),
      moods: ranking([item('leve', 120, 7.1)], [item('sombrio', 30, 8)]),
    },
    mostWatchedFilms: [
      {
        filmId: 'tt0000001',
        title: 'O Farol de Areia',
        year: 2012,
        rating: 10,
        viewings: 4,
      },
      {
        filmId: 'tt0000002',
        title: 'Maré Baixa',
        year: 2015,
        rating: 8,
        viewings: 2,
      },
    ],
  }),
}

/** Quim: four films, two Notas: nothing has enough for "Maior nota". */
export const FEW: StatsPage = {
  name: 'Quim',
  reviewYears: [],
  stats: withTabs({
    ...NOTHING,
    person: 'quim',
    totals: {
      films: 4,
      minutes: 0,
      withoutDuration: 4,
      directors: 3,
      countries: 1,
    },
    ratings: {
      count: 2,
      mean: 8,
      buckets: buckets([0, 0, 0, 0, 0, 0, 1, 0, 1, 0]),
      showRatings: 0,
    },
    decades: [{ decade: 2010, films: 4, rated: 2, mean: 8, titles: [] }],
    genres: ranking([item('Drama', 3, 8, 2), item('Romance', 1, null)]),
  }),
}

/** Iara: nothing seen yet. */
export const EMPTY: StatsPage = {
  name: 'Iara',
  stats: NOTHING,
  reviewYears: [],
}

const YEAR_MONTHS = [14, 3, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0].map(
  (viewings, i) => ({
    month: `2025-${String(i + 1).padStart(2, '0')}`,
    viewings,
  }),
)

/** Bruno's 2025: a busy January, a streak, and a film seen twice. */
export const YEAR: StatsPage = {
  ...FULL,
  stats: withTabs({
    ...FULL.stats,
    period: { year: 2025 },
    totals: {
      films: 16,
      minutes: 1_920,
      withoutDuration: 0,
      directors: 14,
      countries: 5,
    },
    decades: [{ decade: 2020, films: 16, rated: 12, mean: 7.4, titles: [] }],
    mostWatchedFilms: [],
    calendar: {
      months: YEAR_MONTHS,
      weeks: [
        { week: '2025-W01', viewings: 5 },
        { week: '2025-W02', viewings: 4 },
        { week: '2025-W03', viewings: 5 },
        { week: '2025-W06', viewings: 3 },
      ],
      weekdays: [3, 2, 4, 1, 2, 3, 2],
      days: [
        { date: '2025-01-01', viewings: 3 },
        { date: '2025-01-04', viewings: 2 },
        { date: '2025-01-09', viewings: 4 },
        { date: '2025-01-15', viewings: 5 },
        { date: '2025-02-03', viewings: 3 },
      ],
      busyDays: 5,
      streak: { weeks: 3, start: '2025-01-01', end: '2025-01-19' },
      repeats: { first: 16, repeats: 1 },
      released: { inYear: 4, earlier: 12 },
      years: [2022, 2024, 2025],
      titles: calendarTitles(YEAR_MONTHS, [3, 2, 4, 1, 2, 3, 2]),
    },
  }),
}

/** A heavy rater's year of 12 films (#1289): most lists have every count
 * at 1, and the genres run past the first five. */
export const HEAVY_YEAR: StatsPage = {
  ...YEAR,
  stats: {
    ...YEAR.stats,
    genres: ranking(
      [
        item('Drama', 7, 7.9),
        item('Suspense', 4, 7.2),
        item('Comédia', 3, 6.5),
        item('Romance', 3, 7),
        item('Crime', 2, 8),
        item('Guerra', 2, 7.5),
        item('Mistério', 2, 7.1),
        item('Animação', 1, 9),
      ],
      [item('Drama', 7, 7.9), item('Suspense', 4, 7.2)],
    ),
    countries: ranking([item('Brasil', 1, 8), item('Japão', 1, 7)]),
    languages: EMPTY_RANKING,
    crew: {
      ...EMPTY_CREW,
      directors: ranking([
        item('Helena Prado', 1, 9),
        item('Akira Kurosawa', 1, 8),
      ]),
    },
    themes: { tags: EMPTY_RANKING, moods: EMPTY_RANKING },
  },
}

/** Bruno's 2023: no Assistida with a date. */
export const EMPTY_YEAR: StatsPage = {
  ...FULL,
  stats: withTabs({
    ...NOTHING,
    person: 'bruno',
    period: { year: 2023 },
    calendar: {
      ...CALENDAR,
      released: { inYear: 0, earlier: 0 },
      years: [2022, 2024, 2025],
    },
  }),
}

const show = (
  showId: string,
  title: string,
  year: number,
  endYear: number | null,
  episodes: number,
): PersonStats['shows']['mostWatched'][number] => ({
  showId,
  title,
  year,
  endYear,
  episodes,
  minutes: episodes * 45,
  rating: null,
})

/** Bruno's Séries de TV of all time (#629): three shows, one finished. */
export const BRUNO_SHOWS: PersonStats['shows'] = {
  shows: 3,
  episodes: 64,
  minutes: 2_910,
  withoutDuration: 2,
  started: 3,
  finished: [{ showId: 'tt9050701', title: 'Vila Serena', date: '2025-03-02' }],
  months: [],
  years: [
    { year: 2023, episodes: 12 },
    { year: 2024, episodes: 30 },
    { year: 2025, episodes: 22 },
  ],
  mostWatched: [
    show('tt9050701', 'Vila Serena', 2019, 2022, 40),
    show('tt9050702', 'O Vale Calado', 2023, 2023, 16),
    show('tt9050703', 'Estação Norte', 2015, null, 8),
  ],
  creators: ranking([item('Marta Kovač', 2, 8.5)]),
  genres: ranking([item('Drama', 3, 8), item('Mistério', 1, null)]),
}

/** Bruno with his films and his shows. */
export const WITH_SHOWS: StatsPage = {
  ...FULL,
  stats: withTabs({ ...FULL.stats, shows: BRUNO_SHOWS }),
}

/** Lia: no film, only episodes. */
export const ONLY_SHOWS: StatsPage = {
  name: 'Lia',
  reviewYears: [2024],
  stats: withTabs({ ...NOTHING, person: 'lia', shows: BRUNO_SHOWS }),
}

/** Bruno's shows of 2025 (#629): a month by month, one show finished. */
export const BRUNO_SHOWS_2025: PersonStats['shows'] = {
  ...BRUNO_SHOWS,
  shows: 2,
  episodes: 22,
  minutes: 990,
  withoutDuration: 0,
  started: 1,
  months: [6, 4, 2, 0, 0, 3, 7, 0, 0, 0, 0, 0].map((episodes, i) => ({
    month: `2025-${String(i + 1).padStart(2, '0')}`,
    episodes,
  })),
  mostWatched: [
    show('tt9050701', 'Vila Serena', 2019, 2022, 12),
    show('tt9050702', 'O Vale Calado', 2023, 2023, 10),
  ],
}
