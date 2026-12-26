// A film's dates in many countries (#3812), for the site's stories and the
// phone's, in the engine's order: by type, date and country.
import type { ForeignRelease } from './release-dates'

/** Each country, its rating and the day it opened there, in cinemas. */
const CINEMAS: readonly (readonly [string, string | null, string])[] = [
  ['França', 'TP', '2012-05-02'],
  ['Bélgica', 'KT/EA', '2012-05-09'],
  ['Alemanha', '12', '2012-05-17'],
  ['Portugal', 'M/12', '2012-05-24'],
  ['Espanha', '12', '2012-06-01'],
  ['Argentina', null, '2012-06-07'],
  ['Bósnia e Herzegovina', null, '2012-06-14'],
  ['Estados Unidos', 'PG-13', '2012-06-15'],
  ['Reino Unido', '12A', '2012-06-15'],
  ['Japão', 'G', '2012-07-28'],
  ['São Vicente e Granadinas', null, '2012-08-03'],
  ['África do Sul', '13', '2012-08-10'],
]

export const MANY_RELEASES: readonly ForeignRelease[] = [
  {
    country: 'França',
    type: 'premiere',
    date: '2012-04-20',
    rating: 'TP',
  },
  {
    country: 'Estados Unidos',
    type: 'limited',
    date: '2012-06-01',
    rating: 'PG-13',
  },
  ...CINEMAS.map(([country, rating, date]) => ({
    country,
    type: 'theatrical' as const,
    date,
    rating,
  })),
  {
    country: 'Estados Unidos',
    type: 'digital',
    date: '2012-09-11',
    rating: 'PG-13',
  },
  { country: 'Alemanha', type: 'physical', date: '2012-10-05', rating: '12' },
  { country: 'Reino Unido', type: 'tv', date: '2013-12-26', rating: '12A' },
]
