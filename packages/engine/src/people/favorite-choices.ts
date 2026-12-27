import { shownNames } from '../catalog/title.ts'
import { animeOf } from '../catalog/title-kind.ts'
import { Effect } from 'effect'
import { forChildren } from '../households/child-limit.ts'
import { titleSuggestions } from '../households/history.ts'
import { engineError } from '../runtime/EngineError.ts'
import { type Connection, Sqlite } from '../sqlite/Sqlite.ts'
import { isShownSql } from '../catalog/shown-entry.ts'
import {
  FAVORITE_COLUMNS,
  type FavoriteJson,
  favoriteJson,
  resolvePerson,
} from './people.ts'

// What Favoritos offers under her four places (#3197, spec #3166 D24): her highest Notas, or the most voted titles when
// she has no Nota left to offer, and what a name finds. Films, series and anime come together, and a child is offered
// only what she may see. Her Favoritos stay in the pages: the screen hides them as she picks, so one she takes out comes
// back to its place without another read.

/** How many titles a page has. */
const PAGE = 24

/** Where the titles come from. */
export type FavoriteSource = 'ratings' | 'votes' | 'search'

export interface FavoriteChoicesInput {
  /** Slug, name or alias; "dono" is the Dono. */
  readonly person: string
  /** A title's name: what it finds, instead of her Notas. */
  readonly query?: string
  /** The `next` of the page before. */
  readonly after?: string
}

export interface FavoriteChoices {
  readonly source: FavoriteSource
  readonly titles: readonly FavoriteJson[]
  /** The cursor of the next page; null on the last. */
  readonly next: string | null
}

/** Her Notas in force: what she gave, not what a Declarado or a Relato says nor the Perguntas par a par. */
const RATED = `FROM notas_vigentes n JOIN filmes f ON f.id = n.filme_id
  WHERE n.pessoa = ? AND n.tipo = 'nota' AND n.par_a_par = 0`

const hasNotaToOffer = (db: Connection, person: string) =>
  Effect.map(
    db.get(
      `SELECT 1 ${RATED}
         AND n.filme_id NOT IN (SELECT film FROM favorites WHERE person = ?)
       LIMIT 1`,
      person,
      person,
    ),
    (row) => row !== undefined,
  )

const rowsOf = (
  db: Connection,
  source: 'ratings' | 'votes',
  person: string,
  offset: number,
) =>
  source === 'ratings'
    ? db.all(
        `SELECT ${FAVORITE_COLUMNS} ${RATED}
         ORDER BY n.nota DESC, n.data DESC, f.id LIMIT ? OFFSET ?`,
        person,
        PAGE + 1,
        offset,
      )
    : db.all(
        `SELECT ${FAVORITE_COLUMNS} FROM filmes f
         WHERE ${isShownSql('f.id')}
         ORDER BY f.votos DESC, f.id LIMIT ? OFFSET ?`,
        PAGE + 1,
        offset,
      )

/** Where a cursor stands: its source and how many titles came before. */
const placeOf = (after: string) =>
  Effect.gen(function* () {
    const [, source, offset] = /^(ratings|votes):(\d{1,9})$/.exec(after) ?? []
    if (source === undefined || offset === undefined)
      return yield* engineError('invalid_usage', `cursor inválido: '${after}'`)
    return { source: source as 'ratings' | 'votes', offset: Number(offset) }
  })

/** What a name finds, on one page. */
const found = (slug: string, query: string) =>
  Effect.map(titleSuggestions([slug], query), (titles): FavoriteChoices => ({
    source: 'search',
    titles: titles.map((found) => ({
      film: found.id,
      ...shownNames({ ...found, title: found.mainTitle }),
      year: found.year,
      kind: found.kind,
      ...animeOf(found),
    })),
    next: null,
  }))

/** Where the first page starts: her Notas, or the votes when none is left to offer. */
const firstPlace = (slug: string) =>
  Effect.gen(function* () {
    const rated = yield* (yield* Sqlite).read((db) => hasNotaToOffer(db, slug))
    return {
      source: rated ? ('ratings' as const) : ('votes' as const),
      offset: 0,
    }
  })

/** A page of what she may pick as a Favorito. */
export const favoriteChoices = (input: FavoriteChoicesInput) =>
  Effect.gen(function* () {
    const { slug } = yield* resolvePerson(input.person)
    if (input.query !== undefined) return yield* found(slug, input.query)
    const sqlite = yield* Sqlite
    const { source, offset: start } =
      input.after === undefined
        ? yield* firstPlace(slug)
        : yield* placeOf(input.after)
    // A page a child may see nothing of is not a page: the next one is.
    for (let offset = start; ; offset += PAGE) {
      const rows = yield* sqlite.read((db) => rowsOf(db, source, slug, offset))
      const titles = yield* forChildren(
        [slug],
        rows.slice(0, PAGE).map((row) => ({
          id: String(row.id),
          title: favoriteJson(row),
        })),
      )
      const more = rows.length > PAGE
      if (titles.length > 0 || !more)
        return {
          source,
          titles: titles.map(({ title }) => title),
          next: more ? `${source}:${offset + PAGE}` : null,
        } satisfies FavoriteChoices
    }
  })
