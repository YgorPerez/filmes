// The people row of the Galeria's title search (#1477): up to 6 people the
// Catálogo search finds for the query, each with the role they have in the
// most films, so the screen can show them above the covers.

import { Effect } from 'effect'
import type { Link } from '../evidence/strength.ts'
import type { EngineError } from '../runtime/EngineError.ts'
import { num, text } from '../sqlite/row.ts'
import { Sqlite, type SqliteError } from '../sqlite/Sqlite.ts'
import { LINK_PREDICATE } from '../sqlite/vocabulary.ts'
import { searchEntities } from './search.ts'

/** The people in the row, at most. */
const BROWSE_PEOPLE = 6

/** The links a person has, in `LINK_PREDICATE` order: a tie between two
 * goes to the first. */
const PERSON_ROLES = [
  'director',
  'writer',
  'cast',
  'cinematography',
  'producer',
  'creator',
] as const satisfies ReadonlyArray<Link>
type PersonRole = (typeof PERSON_ROLES)[number]

export interface BrowsePerson {
  /** The Wikidata item. */
  readonly id: string
  readonly name: string
  /** The role they have in the most films of the Catálogo. */
  readonly role: PersonRole
}

/** The people `query` finds, in the search's order, with their main role. */
export const browsePeople = (
  query: string,
): Effect.Effect<BrowsePerson[], EngineError | SqliteError, Sqlite> =>
  Effect.gen(function* () {
    const sqlite = yield* Sqlite
    return yield* sqlite.read((db) =>
      Effect.gen(function* () {
        const found = yield* searchEntities(db, query, 'person', BROWSE_PEOPLE)
        return yield* Effect.forEach(found, (person) =>
          db
            .all(
              `SELECT predicado, count(DISTINCT filme_id) AS n FROM arestas
               WHERE entidade_id = ?1
                 AND predicado IN (SELECT value FROM json_each(?2))
               GROUP BY predicado`,
              person.id,
              JSON.stringify(PERSON_ROLES.map((role) => LINK_PREDICATE[role])),
            )
            .pipe(
              Effect.map((rows): BrowsePerson => {
                const films = new Map(
                  rows.map((row) => [text(row, 'predicado'), num(row, 'n')]),
                )
                const count = (role: PersonRole) =>
                  films.get(LINK_PREDICATE[role]) ?? 0
                const role = PERSON_ROLES.reduce((best, next) =>
                  count(next) > count(best) ? next : best,
                )
                return { id: person.id, name: person.label, role }
              }),
            ),
        )
      }),
    )
  })
