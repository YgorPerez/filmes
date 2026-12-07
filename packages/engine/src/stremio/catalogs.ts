// The Stremio add-on's catalogs (#698), for the Pessoa whose link asks:
//
// - "Recomendados pra você": her "Para você" Prateleira (#653), her
//   Recomendação alone with `unseen`;
// - "Sessão de hoje": the current list of the latest open Session she is a
//   Presente of, its confirmed Hoje é este first (#1008); none without one;
// - one per Prateleira by Clima, `mood-1` to `mood-3`, in the shelves'
//   order, named by the Clima (#1008);
// - "Aposta": her Aposta Prateleira (#1008);
// - "Minha lista": her watchlist, from every source, the latest first,
//   without what she has seen.
//
// Stremio keeps the manifest it installed, so a Clima catalog is known by
// its place, not its Clima: when her Climas change, `mood-1` answers her
// first Clima shelf of today under the name she installed. A catalog whose
// shelf is empty today answers no film. The manifest lists only the
// shelves she has on the day it is read.
//
// Each film with the title and the poster the Cartaz shows: TMDB's in
// Portuguese, else the Catálogo's title and no poster. Nothing is written.

import { Effect } from 'effect'
import { shelves, type Shelf } from '../recommendation/shelves.ts'
import { Tmdb } from '../sources/Tmdb.ts'
import { Sqlite } from '../sqlite/Sqlite.ts'
import { numOrNull } from '../sqlite/row.ts'
import { listSessions } from '../sessions/open.ts'
import { stremioOwner } from './stremio.ts'
import { displayTitleSql } from '../catalog/title.ts'

/** The most Clima catalogs: as many as she has Clima shelves. */
const MOOD_CATALOGS = 3

export type StremioCatalogKey =
  | 'recommended'
  | 'session'
  | `mood-${number}`
  | 'bet'
  | 'watchlist'

/** The catalog keys the add-on answers. */
const STREMIO_CATALOGS: ReadonlyArray<StremioCatalogKey> = [
  'recommended',
  'session',
  ...Array.from(
    { length: MOOD_CATALOGS },
    (_, i): StremioCatalogKey => `mood-${i + 1}`,
  ),
  'bet',
  'watchlist',
]

export const isStremioCatalog = (key: string): key is StremioCatalogKey =>
  (STREMIO_CATALOGS as ReadonlyArray<string>).includes(key)

/** One catalog of her manifest, named in Portuguese. */
export interface StremioCatalogEntry {
  readonly id: StremioCatalogKey
  readonly name: string
}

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
SELECT w.filme_id AS id, ${displayTitleSql('f')} AS titulo, f.ano AS ano, max(w.data) AS data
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

/** The shelf a catalog shows today, if she has it. */
const shelfOf = (all: ReadonlyArray<Shelf>, key: StremioCatalogKey) => {
  if (key === 'recommended') return all.find((s) => s.key === 'for_you')
  if (key === 'bet') return all.find((s) => s.key === 'bet')
  const place = /^mood-(\d+)$/.exec(key)?.[1]
  return place === undefined
    ? undefined
    : all.filter((s) => s.key === 'mood')[Number(place) - 1]
}

const shelfFilms = (slug: string, key: StremioCatalogKey) =>
  Effect.map(shelves({ person: slug }), (out) =>
    (shelfOf(out.shelves, key)?.films ?? []).map((film): Listed => ({
      id: film.id,
      title: film.title,
      year: film.year,
    })),
  )

const FILM = `SELECT ${displayTitleSql('filmes')} AS titulo, ano FROM filmes WHERE id = ?`

/** A film the Session's list no longer has, from the Catálogo. */
const catalogFilm = (id: string) =>
  Effect.flatMap(Sqlite, (sqlite) =>
    sqlite.read((db) =>
      Effect.map(db.get(FILM, id), (row): Listed[] =>
        row === undefined
          ? []
          : [{ id, title: String(row.titulo), year: numOrNull(row, 'ano') }],
      ),
    ),
  )

const isListed = (value: unknown): value is Listed & { position: number } =>
  typeof value === 'object' &&
  value !== null &&
  typeof (value as { id?: unknown }).id === 'string'

const sessionOf = (slug: string) =>
  Effect.gen(function* () {
    const { sessions } = yield* listSessions
    const open = sessions.find(
      (s) => s.open && Array.isArray(s.attendees) && s.attendees.includes(slug),
    )
    const list = (
      Array.isArray(open?.recommendation) ? open.recommendation : []
    )
      .filter(isListed)
      .map((film): Listed => ({
        id: film.id,
        title: String(film.title),
        year: typeof film.year === 'number' ? film.year : null,
      }))
    const tonight = open?.tonight ?? null
    if (tonight === null) return list
    const first = list.find((film) => film.id === tonight)
    return [
      ...(first === undefined ? yield* catalogFilm(tonight) : [first]),
      ...list.filter((film) => film.id !== tonight),
    ]
  })

const FIXED_NAMES = {
  recommended: 'Recomendados pra você',
  session: 'Sessão de hoje',
  watchlist: 'Minha lista',
} as const

/** Her manifest's catalogs: the fixed three, and the Clima and Aposta
 * shelves she has today. */
export const stremioCatalogs = (request: { readonly token: string }) =>
  Effect.gen(function* () {
    const slug = yield* stremioOwner(request.token)
    // Her shelves failing leaves the fixed three, never a broken manifest.
    const all = yield* shelves({ person: slug }).pipe(
      Effect.map((out) => out.shelves),
      Effect.orElseSucceed((): ReadonlyArray<Shelf> => []),
    )
    const moods = all
      .filter((s) => s.key === 'mood')
      .slice(0, MOOD_CATALOGS)
      .map((s, i): StremioCatalogEntry => ({
        id: `mood-${i + 1}`,
        name: s.title,
      }))
    const bet: StremioCatalogEntry[] = all.some((s) => s.key === 'bet')
      ? [{ id: 'bet', name: 'Aposta' }]
      : []
    const catalogs: ReadonlyArray<StremioCatalogEntry> = [
      { id: 'recommended', name: FIXED_NAMES.recommended },
      { id: 'session', name: FIXED_NAMES.session },
      ...moods,
      ...bet,
      { id: 'watchlist', name: FIXED_NAMES.watchlist },
    ]
    return { person: slug, catalogs }
  })

/** One catalog of her add-on, with the posters. */
export const stremioCatalog = (request: StremioCatalogRequest) =>
  Effect.gen(function* () {
    const slug = yield* stremioOwner(request.token)
    const listed =
      request.catalog === 'session'
        ? yield* sessionOf(slug)
        : request.catalog === 'watchlist'
          ? yield* watchlistOf(slug)
          : yield* shelfFilms(slug, request.catalog)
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
