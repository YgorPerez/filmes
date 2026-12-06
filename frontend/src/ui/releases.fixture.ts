// The Lançamentos the stories and the tests show (#641), around 2026-11-20,
// as the fixture's recordings list them.
import type { ReleasesPage } from '#/platform/releases'
import milagres from './fixture-posters/tt9000601.svg?url'
import deserto from './fixture-posters/tt9000701.svg?url'

export const RELEASES_BOTH: ReleasesPage = {
  today: '2026-11-20',
  warnings: [],
  items: [
    {
      tmdbId: 64001,
      filmId: 'tt9000601',
      title: 'Pequenos Milagres',
      date: '2026-11-12',
      kind: 'cinema',
      poster: milagres,
      predicted: 8.34,
    },
    {
      tmdbId: 64002,
      filmId: null,
      title: 'Ventania',
      date: '2026-11-19',
      kind: 'cinema',
      poster: null,
      predicted: null,
    },
    {
      tmdbId: 64004,
      filmId: 'tt9000701',
      title: 'Deserto Branco',
      date: '2026-12-10',
      kind: 'cinema',
      poster: deserto,
      predicted: 4.1,
    },
    {
      tmdbId: 64006,
      filmId: null,
      title: 'Maré Alta',
      date: '2026-12-12',
      kind: 'cinema',
      poster: null,
      predicted: null,
    },
  ],
}

export const RELEASES_EMPTY: ReleasesPage = {
  today: '2026-11-20',
  warnings: [],
  items: [],
}

export const RELEASES_NO_KEY: ReleasesPage = {
  today: '2026-11-20',
  warnings: [
    'TMDB sem chave de API (defina FILMES_TMDB_CHAVE); a lista de Lançamentos sai vazia',
  ],
  items: [],
}
