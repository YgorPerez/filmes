// Quem já viu? (#542): the Candidates most likely to reach a Session's
// list, for each Presente with fewer Notas than `[rating_percentile]
// min_ratings`, so she says at once what she has seen (`recordSeenBatch`)
// instead of one Já visto at a time. The films are the top of the Regra
// for the current version's request before the cut, `SEEN_CHECK_FILMS` of
// them, with her Já vistos left out. No Aposta: it is a draw, not a
// likely film. A Session with Feedback lists nobody.

import { Effect } from 'effect'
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

export interface SeenCheckPerson {
  readonly person: string
  readonly name: string
  /** The top of the Regra she has no Já visto for, in its order. */
  readonly films: ReadonlyArray<SeenCheckFilm>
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
    return {
      session,
      people: asked.map(({ person, name, seen }) => ({
        person,
        name,
        films: top.filter((film) => !seen.has(film.id)),
      })),
    }
  })
