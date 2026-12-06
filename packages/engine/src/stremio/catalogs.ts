// The Stremio add-on's catalogs (#698), for the Pessoa whose link asks:
//
// - "Recomendados pra você": her "Para você" Prateleira (#653), her
//   Recomendação alone with `unseen`;
// - "Sessão de hoje": the current list of the latest open Session she is a
//   Presente of; none without one;
// - "Minha lista": her watchlist, from every source, the latest first,
//   without what she has seen.
//
// Each film with the title and the poster the Cartaz shows: TMDB's in
// Portuguese, else the Catálogo's title and no poster. Nothing is written.

import { Effect } from 'effect'
import { shelves } from '../recommendation/shelves.ts'
import { Tmdb } from '../sources/Tmdb.ts'
import { Sqlite } from '../sqlite/Sqlite.ts'
import { numOrNull } from '../sqlite/row.ts'
import { listSessions } from '../sessions/open.ts'
import { stremioOwner } from './stremio.ts'

export const STREMIO_CATALOGS = ['recommended', 'session', 'watchlist'] as const
export type StremioCatalogKey = (typeof STREMIO_CATALOGS)[number]

/** The most films "Minha lista" gives. */
const WATCHLIST_MAX = 100

export interface StremioFilm {
  readonly id: string
  readonly title: string
  readonly year: number | null
  /** The TMDB poster, or null. */
  readonly poster: string | null
}

export interface StremioCatalogRequest {
  /** The add-on token from the link. */
  readonly token: string
  readonly catalog: StremioCatalogKey
}

interface Listed {
  readonly id: string
  readonly title: string
  readonly year: number | null
}

const WATCHLIST = `
SELECT w.filme_id AS id, f.titulo AS titulo, f.ano AS ano, max(w.data) AS data
FROM watchlist w JOIN filmes f ON f.id = w.filme_id
WHERE w.pessoa = ?
  AND NOT EXISTS (
      SELECT 1 FROM ja_vistos j WHERE j.pessoa = w.pessoa AND j.filme_id = w.filme_id)
GROUP BY w.filme_id
ORDER BY data DESC, w.filme_id
LIMIT ${WATCHLIST_MAX}
`

const watchlistOf = (slug: string) =>
  Effect.flatMap(Sqlite, (sqlite) =>
    sqlite.read((db) =>
      Effect.map(db.all(WATCHLIST, slug), (rows) =>
        rows.map((row): Listed => ({
          id: String(row.id),
          title: String(row.titulo),
          year: numOrNull(row, 'ano'),
        })),
      ),
    ),
  )

const recommendedFor = (slug: string) =>
  Effect.map(shelves({ person: slug }), (out) =>
    out.shelves
      .filter((s) => s.key === 'for_you')
      .flatMap((s) => s.films)
      .map((film): Listed => ({
        id: film.id,
        title: film.title,
        year: film.year,
      })),
  )

const isListed = (value: unknown): value is Listed & { position: number } =>
  typeof value === 'object' &&
  value !== null &&
  typeof (value as { id?: unknown }).id === 'string'

const sessionOf = (slug: string) =>
  Effect.map(listSessions, ({ sessions }) => {
    const open = sessions.find(
      (s) => s.open && Array.isArray(s.attendees) && s.attendees.includes(slug),
    )
    const list = Array.isArray(open?.recommendation) ? open.recommendation : []
    return list.filter(isListed).map((film): Listed => ({
      id: film.id,
      title: String(film.title),
      year: typeof film.year === 'number' ? film.year : null,
    }))
  })

/** One catalog of her add-on, with the posters. */
export const stremioCatalog = (request: StremioCatalogRequest) =>
  Effect.gen(function* () {
    const slug = yield* stremioOwner(request.token)
    const listed =
      request.catalog === 'recommended'
        ? yield* recommendedFor(slug)
        : request.catalog === 'session'
          ? yield* sessionOf(slug)
          : yield* watchlistOf(slug)
    const tmdb = yield* Tmdb
    const films = yield* Effect.forEach(listed, (film) =>
      tmdb.card(film.id).pipe(
        Effect.map((card): StremioFilm => ({
          ...film,
          title: card.titlePt ?? film.title,
          poster: card.poster,
        })),
        Effect.orElseSucceed((): StremioFilm => ({ ...film, poster: null })),
      ),
    )
    return { person: slug, films }
  })
