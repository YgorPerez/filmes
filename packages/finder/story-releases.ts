// A film's dates in many countries (#3812), for the site's stories and the
// phone's, in the engine's order: by type, date and country.
import type { FilmRelease } from './release-dates'

/** Each country, its code, its rating and the day it opened there, in cinemas. */
const CINEMAS: readonly (readonly [
  code: string,
  country: string,
  rating: string | null,
  date: string,
])[] = [
  ['FR', 'França', 'TP', '2012-05-02'],
  ['BE', 'Bélgica', 'KT/EA', '2012-05-09'],
  ['DE', 'Alemanha', '12', '2012-05-17'],
  ['PT', 'Portugal', 'M/12', '2012-05-24'],
  ['ES', 'Espanha', '12', '2012-06-01'],
  ['AR', 'Argentina', null, '2012-06-07'],
  ['BA', 'Bósnia e Herzegovina', null, '2012-06-14'],
  ['BR', 'Brasil', '12', '2012-06-14'],
  ['US', 'Estados Unidos', 'PG-13', '2012-06-15'],
  ['GB', 'Reino Unido', '12A', '2012-06-15'],
  ['JP', 'Japão', 'G', '2012-07-28'],
  ['VC', 'São Vicente e Granadinas', null, '2012-08-03'],
  ['ZA', 'África do Sul', '13', '2012-08-10'],
]

export const MANY_RELEASES: readonly FilmRelease[] = [
  {
    code: 'FR',
    country: 'França',
    type: 'premiere',
    date: '2012-04-20',
    rating: 'TP',
  },
  {
    code: 'US',
    country: 'Estados Unidos',
    type: 'limited',
    date: '2012-06-01',
    rating: 'PG-13',
  },
  ...CINEMAS.map(([code, country, rating, date]) => ({
    code,
    country,
    type: 'theatrical' as const,
    date,
    rating,
  })),
  {
    code: 'US',
    country: 'Estados Unidos',
    type: 'digital',
    date: '2012-09-11',
    rating: 'PG-13',
  },
  {
    code: 'DE',
    country: 'Alemanha',
    type: 'physical',
    date: '2012-10-05',
    rating: '12',
  },
  {
    code: 'GB',
    country: 'Reino Unido',
    type: 'tv',
    date: '2013-12-26',
    rating: '12A',
  },
]
