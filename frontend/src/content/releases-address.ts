// The Lançamentos page's address (#641): `/lancamentos`, sorted by date or,
// with `?ordem=nota`, by the Dono's Nota prevista. The filters (#1543) live
// in it too, so a filtered page is a link: `genero` (TMDB genres, a comma
// list), `onde` (`cinema` or TMDB provider ids, a comma list), `lista=sim`,
// `visto=sim|nao` and `prevista=6|7|8`. Client-safe.

import type { ReleasesRequest } from '@filmes/engine'

export const RELEASES_PATH = '/lancamentos'

/** The minimum Nota prevista the filter offers (the engine's
 * `RELEASE_MIN_PREDICTED`). */
export const RELEASE_MINIMUMS = [6, 7, 8] as const
export type ReleaseMinimum = (typeof RELEASE_MINIMUMS)[number]

export type ReleasesSearch = {
  readonly ordem?: 'nota'
  readonly genero?: string
  readonly onde?: string
  readonly lista?: 'sim'
  readonly visto?: 'sim' | 'nao'
  readonly prevista?: ReleaseMinimum
}

const KEYS = [
  'ordem',
  'genero',
  'onde',
  'lista',
  'visto',
  'prevista',
] as const satisfies ReadonlyArray<keyof ReleasesSearch>

/** A comma list's values, trimmed, each once, none empty. */
export const listOf = (value: string | undefined): string[] => [
  ...new Set(
    (value ?? '')
      .split(',')
      .map((part) => part.trim())
      .filter((part) => part !== ''),
  ),
]

const text = (value: unknown) =>
  typeof value === 'string' || typeof value === 'number'
    ? String(value)
    : undefined

/** A list field as the address keeps it: undefined when empty. */
const joined = (values: readonly string[]) =>
  values.length === 0 ? undefined : values.join(',')

/** The page's query from the address; a value that is no filter's is
 * dropped, so a broken link opens the plain page. */
export function releasesSearch(
  search: Record<string, unknown>,
): ReleasesSearch {
  const minimum = Number(search.prevista)
  const read: Record<string, unknown> = {
    ordem: search.ordem === 'nota' ? 'nota' : undefined,
    genero: joined(listOf(text(search.genero)).slice(0, 20)),
    onde: joined(
      listOf(text(search.onde)).filter(
        (where) => where === 'cinema' || /^[1-9]\d{0,8}$/.test(where),
      ),
    ),
    lista: search.lista === 'sim' ? 'sim' : undefined,
    visto:
      search.visto === 'sim' || search.visto === 'nao'
        ? search.visto
        : undefined,
    prevista: RELEASE_MINIMUMS.find((n) => n === minimum),
  }
  return Object.fromEntries(
    KEYS.flatMap((key) => (read[key] === undefined ? [] : [[key, read[key]]])),
  ) as ReleasesSearch
}

/** The page's address for the query. */
export function releasesHref(search: ReleasesSearch): string {
  const query = new URLSearchParams()
  for (const key of KEYS) {
    const value = search[key]
    if (value !== undefined) query.set(key, String(value))
  }
  const words = query.toString()
  return words === '' ? RELEASES_PATH : `${RELEASES_PATH}?${words}`
}

/** `releases`' request for the query, without the viewer. */
export function releasesRequestOf(
  search: ReleasesSearch,
): Omit<ReleasesRequest, 'viewer' | 'from' | 'to'> {
  const genres = listOf(search.genero)
  const where = listOf(search.onde).map((w) =>
    w === 'cinema' ? ('cinema' as const) : Number(w),
  )
  return {
    sort: search.ordem === 'nota' ? 'predicted' : 'date',
    ...(genres.length > 0 && { genres }),
    ...(where.length > 0 && { where }),
    ...(search.lista === 'sim' && { onWatchlist: true }),
    ...(search.visto !== undefined && {
      seen: search.visto === 'sim' ? ('seen' as const) : ('unseen' as const),
    }),
    ...(search.prevista !== undefined && { minPredicted: search.prevista }),
  }
}

/** A film's page (#472). */
export const filmPath = (film: string) => `/filme/${encodeURIComponent(film)}`

/** The id of the film page's Nota scale (#1280). */
export const FILM_RATING_ID = 'sua-nota'

/** A film's page, at its Nota scale: where a cover of Avaliar goes when
 * the page runs without the script (#1280). */
export const filmRatingPath = (film: string) =>
  `${filmPath(film)}#${FILM_RATING_ID}`

/** A film's page on TMDB, its credit when the Catálogo has no page. */
export const tmdbFilmUrl = (tmdbId: number) =>
  `https://www.themoviedb.org/movie/${tmdbId}`
