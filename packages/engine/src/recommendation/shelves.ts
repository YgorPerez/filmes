// The Prateleiras [shelves] (#653): what one Pessoa can browse outside a
// Session. Each shelf is a Recomendação with her alone as Presente and
// `unseen` on, up to `SHELF_SIZE` films, through the same `rank` as any
// other (no second ranking):
//
// - "Para você": the plain Regra order;
// - one per Clima among her `MOOD_SHELVES` most frequent in her last
//   `SESSIONS_READ` Sessions (the Clima asked and only that Clima's
//   films), filled up from `FALLBACK_MOODS`; a Clima of popularity has no
//   films of its own and is left out;
// - "Da sua lista": her watchlist, by the Regra's order;
// - "Aposta": the `BET_SHELF_SIZE` best Apostas, by Nota prevista.
//
// Her Vetos hold; no Session's Restrições do. A shelf with no film is left
// out. Computed on request and kept in memory for the day (`Run.today`),
// per Pessoa, by `ShelfCache`; nothing is written.

import { Context, Effect, Layer } from 'effect'
import { resolvePerson } from '../people/people.ts'
import type { EngineServices } from '../runtime/Engine.ts'
import type { EngineError } from '../runtime/EngineError.ts'
import { Environment } from '../runtime/Environment.ts'
import { Run } from '../runtime/Run.ts'
import { listSessions } from '../sessions/open.ts'
import { Sqlite, type Connection, type SqliteError } from '../sqlite/Sqlite.ts'
import { text } from '../sqlite/row.ts'
import { chooseCandidates } from './candidates.ts'
import { readConstraints } from './constraints/index.ts'
import type { ConstraintRequest } from './constraints/index.ts'
import { resolveMoods } from './moods.ts'
import { rank, type RankOptions, type RecommendedFilm } from './recommend.ts'

const SHELF_SIZE = 12
const BET_SHELF_SIZE = 5
/** How many Clima shelves, and the Sessions their Climas come from. */
const MOOD_SHELVES = 3
const SESSIONS_READ = 10
/** The Climas of a Pessoa whose Sessions name fewer. */
const FALLBACK_MOODS: ReadonlyArray<string> = ['leve', 'tenso', 'pra pensar']

export type ShelfKey = 'for_you' | 'mood' | 'watchlist' | 'bet'

export interface Shelf {
  readonly key: ShelfKey
  /** In Portuguese, as the home shows it. */
  readonly title: string
  /** Only on a Clima shelf: the Clima's name. */
  readonly mood?: string
  readonly films: ReadonlyArray<RecommendedFilm>
}

export interface Shelves {
  /** Her slug. */
  readonly person: string
  /** The day they were computed for. */
  readonly date: string
  readonly shelves: ReadonlyArray<Shelf>
  readonly warnings: ReadonlyArray<string>
}

export interface ShelvesRequest {
  /** Slug, name or nickname, or "dono". */
  readonly person: string
}

type ShelvesEffect<A> = Effect.Effect<
  A,
  EngineError | SqliteError,
  EngineServices | Run
>

/** The shelves computed today, per Pessoa, for the life of the process. */
export class ShelfCache extends Context.Service<
  ShelfCache,
  {
    readonly get: (person: string, date: string) => Shelves | undefined
    /** Keeps `shelves`, and forgets every other day's. */
    readonly set: (shelves: Shelves) => void
    /** Drops hers: what she changed shows before the day ends. */
    readonly forget: (person: string) => void
  }
>()('@filmes/engine/recommendation/ShelfCache') {
  static readonly layer: Layer.Layer<ShelfCache> = Layer.effect(
    ShelfCache,
    Effect.sync(() => {
      const kept = new Map<string, Shelves>()
      return ShelfCache.of({
        get: (person, date) => {
          const found = kept.get(person)
          return found?.date === date ? found : undefined
        },
        set: (shelves) => {
          for (const [person, old] of kept)
            if (old.date !== shelves.date) kept.delete(person)
          kept.set(shelves.person, shelves)
        },
        forget: (person) => {
          kept.delete(person)
        },
      })
    }),
  )
}

/** Her Climas, the most frequent in her last Sessions first (on a tie,
 * the one used last), filled up from `FALLBACK_MOODS`. */
const moodsOf = (person: string): ShelvesEffect<ReadonlyArray<string>> =>
  Effect.gen(function* () {
    const { sessions } = yield* listSessions
    const counts = new Map<string, number>()
    for (const session of sessions
      .filter((s) => Array.isArray(s.attendees) && s.attendees.includes(person))
      .slice(0, SESSIONS_READ))
      for (const name of new Set(session.moods))
        counts.set(name, (counts.get(name) ?? 0) + 1)
    const frequent = [...counts]
      .toSorted(([, a], [, b]) => b - a)
      .map(([name]) => name)
    const { moods } = yield* resolveMoods([...frequent, ...FALLBACK_MOODS])
    const out: string[] = []
    for (const mood of moods)
      if (mood.popularity === null && !out.includes(mood.name))
        out.push(mood.name)
    return out.slice(0, MOOD_SHELVES)
  })

const WATCHLIST = 'SELECT DISTINCT filme_id FROM watchlist WHERE pessoa = ?'

const ranked = (
  db: Connection,
  person: string,
  request: ConstraintRequest,
  options: Partial<RankOptions> = {},
): ShelvesEffect<ReadonlyArray<RecommendedFilm>> =>
  Effect.gen(function* () {
    const constraints = yield* readConstraints({ ...request, unseen: true })
    const out = yield* rank(db, {
      attendees: [person],
      count: SHELF_SIZE,
      constraints,
      ...options,
    })
    return out.films
  })

/** Her watchlist's films among the Candidates. */
const watchlistShelf = (db: Connection, person: string) =>
  Effect.gen(function* () {
    const { weights } = yield* Environment
    const listed = new Set(
      (yield* db.all(WATCHLIST, person)).map((row) => text(row, 'filme_id')),
    )
    if (listed.size === 0) return []
    const films = new Map(
      [...(yield* chooseCandidates(db, weights))].filter(([id]) =>
        listed.has(id),
      ),
    )
    return yield* ranked(
      db,
      person,
      {},
      { selection: { films, popular: [...films.keys()] } },
    )
  })

const capitalized = (name: string) =>
  name.charAt(0).toLocaleUpperCase('pt-BR') + name.slice(1)

const compute = (person: string, date: string): ShelvesEffect<Shelves> =>
  Effect.gen(function* () {
    const moods = yield* moodsOf(person)
    const shelves = yield* (yield* Sqlite).read(
      (db): ShelvesEffect<ReadonlyArray<Shelf>> =>
        Effect.gen(function* () {
          const all: Shelf[] = [
            {
              key: 'for_you',
              title: 'Para você',
              films: yield* ranked(db, person, {}),
            },
          ]
          for (const mood of moods)
            all.push({
              key: 'mood',
              title: capitalized(mood),
              mood,
              films: yield* ranked(
                db,
                person,
                { onlyMoods: [mood] },
                { moods: [mood] },
              ),
            })
          all.push(
            {
              key: 'watchlist',
              title: 'Da sua lista',
              films: yield* watchlistShelf(db, person),
            },
            {
              key: 'bet',
              title: 'Aposta',
              films: yield* ranked(
                db,
                person,
                {},
                { count: BET_SHELF_SIZE, bestBets: true },
              ),
            },
          )
          return all.filter((shelf) => shelf.films.length > 0)
        }),
    )
    const warnings = [...new Set(yield* (yield* Run).warnings)]
    return { person, date, shelves, warnings }
  })

/** Her shelves, from the cache when computed today. */
export const shelves = (
  request: ShelvesRequest,
): Effect.Effect<Shelves, EngineError | SqliteError, EngineServices | Run> =>
  Effect.gen(function* () {
    const { slug } = yield* resolvePerson(request.person)
    const { today } = yield* Run
    const cache = yield* ShelfCache
    const cached = cache.get(slug, today)
    if (cached !== undefined) return cached
    const computed = yield* compute(slug, today)
    cache.set(computed)
    return computed
  })
