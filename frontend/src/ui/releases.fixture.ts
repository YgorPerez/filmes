// The Lançamentos the stories and the tests show (#641), around 2026-11-20,
// as the fixture's recordings list them.
import type { ReleasesPage } from '#/platform/releases'
import type { GalleryService } from '#/platform/gallery-services'
import milagres from './fixture-posters/tt9000601.svg?url'
import deserto from './fixture-posters/tt9000701.svg?url'

const SERVICES: ReadonlyArray<GalleryService> = [
  { id: 8, name: 'Netflix', logo: null },
  { id: 119, name: 'Amazon Prime Video', logo: null },
]

const GENRES = ['Ação', 'Aventura', 'Drama', 'Família', 'Mistério', 'Thriller']

export const RELEASES_BOTH: ReleasesPage = {
  today: '2026-11-20',
  warnings: [],
  genres: GENRES,
  services: SERVICES,
  items: [
    {
      tmdbId: 64001,
      filmId: 'tt9000601',
      title: 'Pequenos Milagres',
      genres: ['Drama', 'Família'],
      date: '2026-11-12',
      kind: 'cinema',
      poster: milagres,
      predicted: 8.34,
      confidence: 0.9,
      safe: 7.91,
    },
    {
      tmdbId: 64002,
      filmId: null,
      title: 'Ventania',
      genres: ['Ação', 'Thriller'],
      date: '2026-11-19',
      kind: 'cinema',
      poster: null,
      predicted: null,
      confidence: null,
      safe: null,
    },
    {
      tmdbId: 64004,
      filmId: 'tt9000701',
      title: 'Deserto Branco',
      genres: ['Drama', 'Mistério'],
      date: '2026-12-10',
      kind: 'cinema',
      poster: deserto,
      predicted: 4.1,
      confidence: 0.55,
      safe: 2.86,
    },
    {
      tmdbId: 64006,
      filmId: null,
      title: 'Maré Alta',
      genres: ['Aventura'],
      date: '2026-12-12',
      kind: 'cinema',
      poster: null,
      predicted: null,
      confidence: null,
      safe: null,
    },
  ],
}

/** Na minha lista on: only Pequenos Milagres, and the two films outside
 * the Catálogo left out. */
export const RELEASES_LISTED: ReleasesPage = {
  today: '2026-11-20',
  warnings: [],
  genres: GENRES,
  services: SERVICES,
  outside: 2,
  items: RELEASES_BOTH.items.slice(0, 1),
}

export const RELEASES_EMPTY: ReleasesPage = {
  today: '2026-11-20',
  warnings: [],
  genres: [],
  services: SERVICES,
  items: [],
}

export const RELEASES_NO_KEY: ReleasesPage = {
  today: '2026-11-20',
  genres: [],
  services: [],
  warnings: [
    'TMDB sem chave de API (defina FILMES_TMDB_CHAVE); a lista de Lançamentos sai vazia',
  ],
  items: [],
}
