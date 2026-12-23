// Titles for the finder stories (#2722): the web stories' fixture posters
// and made-up facts, one per state a card shows.
import farol from '../../frontend/src/ui/fixture-posters/tt9000101.svg?url'
import milagres from '../../frontend/src/ui/fixture-posters/tt9000601.svg?url'
import type { Film } from './screens'

export const FILMS: readonly Film[] = [
  {
    id: 'tt9000101',
    title: 'O Farol de Areia',
    year: 2012,
    runtimeMinutes: 104,
    poster: farol,
    predicted: { value: 8.6, confidence: 0.72 },
    imdbRating: 7.6,
  },
  {
    id: 'tt9000601',
    title: 'Milagres de Domingo',
    year: 2019,
    runtimeMinutes: 96,
    poster: milagres,
    position: 40 * 60000,
    lengthMs: 96 * 60000,
  },
  {
    id: 'tt9000301',
    title: 'Cais',
    year: 2008,
    runtimeMinutes: 88,
    seen: 8,
    imdbRating: 6.9,
  },
  {
    id: 'tt9000701',
    kind: 'show',
    title: 'Vila Serena, uma série com um título comprido',
    year: 2021,
    seasonCount: 3,
    episode: { code: 'T2:E4' },
    progress: 0.3,
  },
]

/** A full shelf (#2940): short and long titles, with and without a Nota
 * prevista, an IMDb rating, a year, a Já vi, an episode and progress. */
export const FULL_SHELF: readonly Film[] = [
  FILMS[0]!,
  {
    id: 'tt9000602',
    title: 'Aquele Querido Mês de Agosto em que Ninguém Voltou para Casa',
    year: 1998,
    runtimeMinutes: 147,
    poster: milagres,
    predicted: { value: 7.8, confidence: 0.6 },
    imdbRating: 7.1,
    position: 40 * 60000,
    lengthMs: 147 * 60000,
  },
  FILMS[2]!,
  FILMS[3]!,
  { id: 'tt9000603', title: 'Ó', poster: farol, seen: 'seen', year: 2024 },
  { id: 'tt9000604', title: 'Sem ano nem nota ainda', poster: milagres },
  {
    id: 'tt9000605',
    title: 'Otorrinolaringologistas',
    year: 1974,
    poster: farol,
    seen: 9,
    predicted: { value: 10, confidence: 0.9 },
    imdbRating: 10,
  },
]
