// Quem já viu? (#542): the Candidates most likely to reach a Session's
// list, for each Presente with fewer Notas than `[rating_percentile]
// min_ratings`, so she says at once what she has seen (`recordSeenBatch`)
// instead of one Já visto at a time. The films are the top of the Regra
// for the current version's request before the cut, `SEEN_CHECK_FILMS` of
// them, with her Já vistos left out. No Aposta: it is a draw, not a
// likely film. A Session with Feedback lists nobody.

import { Effect } from 'effect'
import { sagaFilms, sagasOfFilms, type SagaFilm } from '../catalog/sagas.ts'
import type { FilmRef } from '../catalog/search.ts'
import type { DataStore } from '../data/DataStore.ts'
import { hasFewRatings } from '../people/rating-scale.ts'
import {
  inheritConstraints,
  readConstraints,
} from '../recommendation/constraints/index.ts'
import { rankRequest } from '../recommendation/recommend.ts'
import type { EngineServices } from '../runtime/Engine.ts'
import type { EngineError } from '../runtime/EngineError.ts'
import { Environment } from '../runtime/Environment.ts'
import type { Run } from '../runtime/Run.ts'
import { text } from '../sqlite/row.ts'
import { Sqlite, type Connection, type SqliteError } from '../sqlite/Sqlite.ts'
import { isOpen, readSession, sessionAttendees } from './file.ts'
import { sessionRedoRequest } from './redo-request.ts'
import { storedIn } from './redo.ts'

/** How many of the top of the Regra the list has. */
export const SEEN_CHECK_FILMS = 30

export interface SeenCheckFilm extends FilmRef {
  readonly poster: string | null
}

/** Two or more of her films that belong to one Saga (#1491): the grid
 * shows them as one cover that opens the whole saga. */
export interface SeenCheckSaga {
  /** The saga's Wikidata id (Q...). */
  readonly id: string
  readonly label: string
  /** Her films of the saga, in the order of `films`: 2 or more. */
  readonly listed: ReadonlyArray<string>
  /** All the saga's films, in release order, with what she has seen. */
  readonly films: ReadonlyArray<SagaFilm>
}

export interface SeenCheckPerson {
  readonly person: string
  readonly name: string
  /** The top of the Regra she has no Já visto for, in its order. */
  readonly films: ReadonlyArray<SeenCheckFilm>
  /** The sagas 2 or more of `films` belong to; a film in two sagas goes
   * to the one with more of them. */
  readonly sagas: ReadonlyArray<SeenCheckSaga>
}

export interface SeenCheck {
  readonly session: string
  /** Only the Presentes below the Nota minimum; empty when none is. */
  readonly people: ReadonlyArray<SeenCheckPerson>
}

interface Asked {
  readonly person: string
  readonly name: string
  readonly seen: ReadonlySet<string>
}

/** The Presentes below the minimum, with their name and Já vistos. */
const askedIn = (
  db: Connection,
  attendees: ReadonlyArray<string>,
): Effect.Effect<Asked[], SqliteError, Environment> =>
  Effect.gen(function* () {
    const { weights } = yield* Environment
    const asked: Asked[] = []
    for (const person of attendees) {
      if (!(yield* hasFewRatings(db, person, weights))) continue
      const [row] = yield* db.all(
        'SELECT nome FROM pessoas WHERE slug = ?',
        person,
      )
      const seen = yield* db.all(
        'SELECT DISTINCT filme_id FROM ja_vistos WHERE pessoa = ?',
        person,
      )
      asked.push({
        person,
        name: row === undefined ? person : text(row, 'nome'),
        seen: new Set(seen.map((r) => text(r, 'filme_id'))),
      })
    }
    return asked
  })

/** The top of the Regra for the Session's current request. */
const topOf = (
  session: string,
): Effect.Effect<
  ReadonlyArray<SeenCheckFilm>,
  EngineError | SqliteError,
  EngineServices | Run
> =>
  Effect.gen(function* () {
    const { frontmatter } = yield* readSession(session)
    const asking = inheritConstraints(
      yield* sessionRedoRequest(session),
      storedIn(frontmatter),
    )
    const asked = [
      ...(yield* readConstraints(asking)),
      ...(asking.constraints ?? []),
    ]
    const ranked = yield* rankRequest(asking, SEEN_CHECK_FILMS, asked)
    return ranked.films.map(({ id, title, year, poster }) => ({
      id,
      title,
      year,
      poster,
    }))
  })

/** Which saga each of `films` goes to: of its sagas, the one with more of
 * `films` (a tie, the lower id); only sagas left with 2 or more. */
const groupBySaga = (
  films: ReadonlyArray<string>,
  sagasOf: ReadonlyMap<string, ReadonlyArray<string>>,
): Map<string, string[]> => {
  const count = new Map<string, number>()
  for (const film of films)
    for (const saga of sagasOf.get(film) ?? [])
      count.set(saga, (count.get(saga) ?? 0) + 1)
  const grouped = new Map<string, string[]>()
  for (const film of films) {
    const [best] = [...(sagasOf.get(film) ?? [])].sort(
      (a, b) => count.get(b)! - count.get(a)! || (a < b ? -1 : 1),
    )
    if (best !== undefined)
      grouped.set(best, [...(grouped.get(best) ?? []), film])
  }
  for (const [saga, listed] of grouped)
    if (listed.length < 2) grouped.delete(saga)
  return grouped
}

/** Her sagas among `films`, each with all its films and what she saw. */
const sagasFor = (
  person: string,
  films: ReadonlyArray<SeenCheckFilm>,
  sagasOf: ReadonlyMap<string, ReadonlyArray<string>>,
) =>
  Effect.forEach(
    groupBySaga(
      films.map((f) => f.id),
      sagasOf,
    ),
    ([saga, listed]) =>
      Effect.map(sagaFilms({ saga, person }), (whole) => ({
        id: whole.id,
        label: whole.label,
        listed,
        films: whole.films,
      })),
  )

/** The Quem já viu? list of Session `session`. */
export const seenCheck = (
  session: string,
): Effect.Effect<
  SeenCheck,
  EngineError | SqliteError,
  EngineServices | Run | Environment | DataStore
> =>
  Effect.gen(function* () {
    const { frontmatter } = yield* readSession(session)
    if (!isOpen(frontmatter)) return { session, people: [] }
    const attendees = sessionAttendees(frontmatter)
    const asked = yield* (yield* Sqlite).read((db) => askedIn(db, attendees))
    if (asked.length === 0) return { session, people: [] }
    const top = yield* topOf(session)
    const sagasOf = yield* sagasOfFilms(top.map((f) => f.id))
    const people = yield* Effect.forEach(asked, ({ person, name, seen }) => {
      const films = top.filter((film) => !seen.has(film.id))
      return Effect.map(sagasFor(person, films, sagasOf), (sagas) => ({
        person,
        name,
        films,
        sagas,
      }))
    })
    return { session, people }
  })
