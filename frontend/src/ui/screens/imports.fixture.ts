// Bruno's imports for the Importar and Levar daqui screen stories (#2723):
// one Letterboxd ZIP in, two films waiting in the queue, and one Lista to
// take away.
import type { PersonImportsView } from '../people'

const FACTS = { ratings: 0, seen: 0, stated: 0, watchlist: 0 }
const FILMS = { rated: 0, seen: 0, watchlist: 0 }

export const IMPORTS: PersonImportsView = {
  person: 'bruno',
  name: 'Bruno',
  own: true,
  imports: [
    {
      kind: 'letterboxd',
      file: 'letterboxd-bruno-2026-11-02.zip',
      date: '2026-11-02',
      original: 'letterboxd-bruno-2026-11-02.zip',
    },
  ],
  letterboxd: {
    person: 'bruno',
    films: 214,
    resolved: { wikidata: 190, tmdb: 20, manual: 2 },
    discarded: { wikidata: 0, tmdb: 0, manual: 0 },
    queued: 2,
    queue: [],
    discardedItems: [],
  },
  trakt: { ratings: 0, seen: 0, watchlist: 0 },
  imdb: { ratings: 0, watchlist: 0 },
  simkl: { ratings: 0, seen: 0, watchlist: 0 },
  tvtime: FACTS,
  csv: FACTS,
  netflix: { ...FACTS, series: 0 },
  films: {
    trakt: FILMS,
    imdb: FILMS,
    simkl: FILMS,
    tvtime: FILMS,
    csv: FILMS,
    netflix: FILMS,
  },
  leftOut: { trakt: [], imdb: [], simkl: [], tvtime: [], csv: [], netflix: [] },
  traktLink: { available: true, connected: false },
  lists: [{ id: 'lista-1', title: 'Para ver com a Lia', films: 12 }],
}
