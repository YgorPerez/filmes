// "Em N Listas" (#1174, map #1173): on a film's page, the public Listas
// that hold the film and that the viewer may see, the ones of the Pessoas
// she follows first, then the last edited and, on the same day, by title.
// It reads the derived tables
// (`film_lists`, `film_list_items`, `follows`) and asks the visibility rule
// about each Lista, like the Feed (#598): a closed Perfil, a Bloqueio and an
// Oculto keep it out, and a private Lista never shows here, hers neither.
// Not Evidência: nothing of the Recomendação reads it.

import { Effect } from 'effect'
import { displayTitleSql } from '../catalog/title.ts'
import type { DataStore } from '../data/DataStore.ts'
import { readPersonBySlug } from '../people/people.ts'
import type { Environment } from '../runtime/Environment.ts'
import { engineError, type EngineError } from '../runtime/EngineError.ts'
import { Sqlite, type Connection, type SqliteError } from '../sqlite/Sqlite.ts'
import type { FeedPerson } from './feed.ts'
import { visibilityFor, type Viewer, type Visibility } from './visibility.ts'

/** How many Listas a page has. */
export const LISTS_WITH_FILM_PAGE_SIZE = 50

export interface ListsWithFilmInput {
  /** The film's Catalog id (tt...). */
  readonly film: string
  /** Quem olha; `null` follows no one. */
  readonly viewer: Viewer
  /** 1 and up; 1 when left out. */
  readonly page?: number
  /** How many a page has; `LISTS_WITH_FILM_PAGE_SIZE` when left out. */
  readonly pageSize?: number
}

export interface ListWithFilm {
  readonly id: string
  readonly title: string
  readonly owner: FeedPerson
  /** How many films the Lista has. */
  readonly films: number
  readonly ranked: boolean
  /** The viewer follows its owner. */
  readonly followed: boolean
}

/** Listas com o filme [lists with film]. */
export interface ListsWithFilm {
  readonly film: string
  /** The film's title as the screens show it; null out of the Catálogo. */
  readonly title: string | null
  readonly kind: 'film' | 'show'
  readonly page: number
  /** How many the viewer may see, over every page. */
  readonly total: number
  /** Whether a later page has more. */
  readonly more: boolean
  readonly lists: readonly ListWithFilm[]
}

type Row = Omit<ListWithFilm, 'owner'> & { readonly owner: string }

/** The public Listas with the film that the rule lets through, the
 * followed owners' first, then the last edited, then by title (the id is
 * random, so it only breaks a tie of both). */
const visibleLists = (
  db: Connection,
  rule: Visibility,
  viewer: Viewer,
  film: string,
) =>
  Effect.map(
    db.all(
      `SELECT l.id, l.owner, l.title, l.ranked,
              (SELECT COUNT(*) FROM film_list_items n WHERE n.list = l.id)
                AS films,
              EXISTS (SELECT 1 FROM follows f
                       WHERE f.follower = ? AND f.followed = l.owner)
                AS followed
         FROM film_lists l
        WHERE l.visibility = 'public'
          AND l.id IN (SELECT list FROM film_list_items WHERE film = ?)
        ORDER BY followed DESC, l.edited_on DESC, l.title COLLATE NOCASE, l.id`,
      viewer,
      film,
    ),
    (rows) =>
      rows
        .map((row): Row => ({
          id: String(row['id']),
          title: String(row['title']),
          owner: String(row['owner']),
          films: Number(row['films']),
          ranked: row['ranked'] === 1,
          followed: row['followed'] === 1,
        }))
        .filter((list) =>
          rule.canSee({
            owner: list.owner,
            visibility: 'public',
            hidden: false,
            target: `list:${list.id}`,
          }),
        ),
  )

/** The film's title and kind; none out of the Catálogo. */
const filmOf = (db: Connection, film: string) =>
  db.get(
    `SELECT ${displayTitleSql('filmes')} AS titulo, kind FROM filmes WHERE id = ?`,
    film,
  )

/** The public Listas with `film` that `viewer` may see, a page at a time. */
export const listsWithFilm = (
  input: ListsWithFilmInput,
): Effect.Effect<
  ListsWithFilm,
  EngineError | SqliteError,
  DataStore | Environment | Sqlite
> =>
  Effect.gen(function* () {
    const { film, viewer } = input
    const page = input.page ?? 1
    const size = input.pageSize ?? LISTS_WITH_FILM_PAGE_SIZE
    if (!Number.isInteger(page) || page < 1)
      return yield* engineError('invalid_usage', `página inválida: ${page}`)
    if (!Number.isInteger(size) || size < 1)
      return yield* engineError('invalid_usage', `página de ${size} Listas`)
    const rule = yield* visibilityFor(viewer)
    const sqlite = yield* Sqlite
    const { all, row } = yield* sqlite.read((db) =>
      Effect.all({
        all: visibleLists(db, rule, viewer, film),
        row: filmOf(db, film),
      }),
    )
    const start = (page - 1) * size
    const lists = yield* Effect.forEach(
      all.slice(start, start + size),
      (list) =>
        Effect.map(readPersonBySlug(list.owner), (person) => ({
          ...list,
          owner: { handle: list.owner, name: person.name },
        })),
    )
    return {
      film,
      title: row === undefined ? null : String(row['titulo']),
      kind: row?.['kind'] === 'show' ? 'show' : 'film',
      page,
      total: all.length,
      more: start + size < all.length,
      lists,
    }
  })
