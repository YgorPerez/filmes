// Retrospectivas for the stories and the tests of the page (#624): a full
// year, a thin one and an empty one.

import type { ReviewViewing, StatsFilm, YearInReview } from '@filmes/engine'
import type { YearInReviewPage } from '#/platform/year-in-review'
import farol from './fixture-posters/tt9000101.svg?url'
import milagres from './fixture-posters/tt9000601.svg?url'
import deserto from './fixture-posters/tt9000701.svg?url'
import cafe from './fixture-posters/tt9000801.svg?url'
import { BRUNO_SHOWS_2025, NO_SHOWS } from './stats.fixture'

const film = (
  filmId: string,
  title: string,
  year: number,
  rating: number | null,
): StatsFilm => ({ filmId, title, year, rating })

const FAROL = film('tt9000101', 'O Farol de Areia', 2012, 9)
const MILAGRES = film('tt9000601', 'Pequenos Milagres', 2019, 10)
const DESERTO = film('tt9000701', 'Deserto Branco', 2015, 8)
const CAFE = film('tt9000801', 'Café Amargo', 2022, 7)
const LINHA = film('tt9000802', 'Linha Cruzada', 2024, 6)
const MARE = film('tt9000102', 'Maré Baixa', 2015, null)

const seen = (
  f: StatsFilm,
  count: number,
  date: string,
  repeat = false,
): ReviewViewing => ({ ...f, count, date, repeat })

const NOTHING: YearInReview = {
  person: 'iara',
  year: 2025,
  totals: { films: 0, viewings: 0, minutes: 0, withoutDuration: 0 },
  first: null,
  last: null,
  milestones: [],
  top: [],
  director: null,
  actor: null,
  repeats: { first: 0, repeats: 0 },
  released: { inYear: 0, earlier: 0 },
  streak: null,
  shows: NO_SHOWS,
  sessions: 0,
  favouriteChoice: null,
}

/** Bruno's 2025: 112 films, two milestones, a full top 5, a Session. */
export const FULL_YEAR: YearInReviewPage = {
  name: 'Bruno',
  review: {
    ...NOTHING,
    person: 'bruno',
    totals: {
      films: 112,
      viewings: 120,
      minutes: 13_250,
      withoutDuration: 2,
    },
    first: seen(MILAGRES, 1, '2025-01-01'),
    last: seen(CAFE, 120, '2025-12-30'),
    milestones: [
      seen(FAROL, 50, '2025-05-14', true),
      seen(DESERTO, 100, '2025-10-02'),
    ],
    top: [MILAGRES, FAROL, DESERTO, CAFE, LINHA],
    director: {
      key: 'Q9000001',
      label: 'Helena Prado',
      films: 6,
      rated: 5,
      mean: 8.4,
      titles: [FAROL],
    },
    actor: {
      key: 'nm0000001',
      label: 'Fernanda Montenegro',
      films: 4,
      rated: 4,
      mean: 8,
      titles: [MILAGRES],
    },
    repeats: { first: 112, repeats: 8 },
    released: { inYear: 14, earlier: 98 },
    streak: { weeks: 23, start: '2025-03-03', end: '2025-08-09' },
    shows: BRUNO_SHOWS_2025,
    sessions: 7,
    favouriteChoice: {
      session: '2025-06-20-bruno-iara',
      date: '2025-06-20',
      film: 'tt9000601',
      title: 'Pequenos Milagres',
      pickedBy: ['iara'],
      rating: 10,
      reaction: null,
    },
  },
  covers: {
    tt9000101: farol,
    tt9000601: milagres,
    tt9000701: deserto,
    tt9000801: cafe,
  },
}

/** Quim's 2025: three films, no Notas, no Session, no poster. */
export const THIN_YEAR: YearInReviewPage = {
  name: 'Quim',
  review: {
    ...NOTHING,
    person: 'quim',
    totals: { films: 3, viewings: 3, minutes: 0, withoutDuration: 3 },
    first: seen(MARE, 1, '2025-02-08'),
    last: seen(LINHA, 3, '2025-11-15'),
    repeats: { first: 3, repeats: 0 },
    released: { inYear: 0, earlier: 3 },
    streak: { weeks: 1, start: '2025-02-08', end: '2025-02-08' },
  },
  covers: {},
}

/** Iara's 2025: nothing seen with a date. */
export const EMPTY_REVIEW: YearInReviewPage = {
  name: 'Iara',
  review: NOTHING,
  covers: {},
}

/** Lia's 2025: no film, only episodes (#629). */
export const SHOWS_ONLY_YEAR: YearInReviewPage = {
  name: 'Lia',
  review: { ...NOTHING, person: 'lia', shows: BRUNO_SHOWS_2025 },
  covers: {},
}
