// The Lançamentos page's address (#641): `/lancamentos`, sorted by date or,
// with `?ordem=nota`, by the Dono's Nota prevista. Client-safe.

import type { ReleaseSort } from '@filmes/engine'

export const RELEASES_PATH = '/lancamentos'

export type ReleasesOrder = 'data' | 'nota'

/** `?ordem=`: anything but `nota` is the date order. */
export const releasesOrder = (value: unknown): ReleasesOrder =>
  value === 'nota' ? 'nota' : 'data'

export const releasesPath = (order: ReleasesOrder) =>
  order === 'nota' ? `${RELEASES_PATH}?ordem=nota` : RELEASES_PATH

export const engineSort = (order: ReleasesOrder): ReleaseSort =>
  order === 'nota' ? 'predicted' : 'date'

/** A film's page (#472). */
export const filmPath = (film: string) => `/filme/${encodeURIComponent(film)}`

/** A film's page on TMDB, its credit when the Catálogo has no page. */
export const tmdbFilmUrl = (tmdbId: number) =>
  `https://www.themoviedb.org/movie/${tmdbId}`
