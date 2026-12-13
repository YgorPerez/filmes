// The Prateleiras [shelves] (#653): what one Pessoa can browse outside a
// Session. Each shelf is a Recomendação with her alone as Presente and
// `unseen` on, up to `SHELF_MAX` films, through the same `rank` as any
// other (no second ranking). `shelves` gives each shelf's first page, the
// row the home opens on (`SHELF_PAGE` films, the Aposta `BET_SHELF_SIZE`);
// `shelfPage` the rest, a page at a time, in the same order (#1479):
//
// - "Para você": the plain Regra order;
// - one per Clima among her `MOOD_SHELVES` most frequent in her last
//   `SESSIONS_READ` Sessions (the Clima asked and only that Clima's
//   films), filled up from `FALLBACK_MOODS`; a Clima of popularity has no
//   films of its own and is left out;
// - "Da sua lista": her watchlist, by the Regra's order;
// - "Aposta": the `BET_SHELF_SIZE` best Apostas, by the safe score of
//   the Nota prevista (#1702).
//
// Below Para você, each shelf skips the films the first pages above it
// already show, in the page's order, and the films of the Session Hoje
// shows today (her latest open Session of today), and fills up from the
// next ones in its order (#1418). Para você keeps its own top.
//
// Her Vetos hold; no Session's Restrições do. A shelf with no film is left
// out. Computed on request and kept in memory for the day (`Run.today`),
// per Pessoa and the films of today's Session, by `ShelfCache`; nothing is
// written.

import type { StoredSet } from '../catalog/PredictionStore.ts'
import { freshPredictions } from '../catalog/stored-predictions.ts'
import { Context, Effect, Layer } from 'effect'
import { resolvePerson } from '../people/people.ts'
import type { EngineServices } from '../runtime/Engine.ts'
import type { EngineError } from '../runtime/EngineError.ts'
import { Environment } from '../runtime/Environment.ts'
import { Run } from '../runtime/Run.ts'
import { searchKey } from '../catalog/search-key.ts'
import { engineError } from '../runtime/EngineError.ts'
import { listSessions, type SessionSummary } from '../sessions/open.ts'
import { Sqlite, type Connection, type SqliteError } from '../sqlite/Sqlite.ts'
import { text } from '../sqlite/row.ts'
import { chooseCandidates } from './candidates.ts'
import { readConstraints } from './constraints/index.ts'
import type { ConstraintRequest } from './constraints/index.ts'
import { resolveMoods } from './moods.ts'
import { rank, type RankOptions, type RecommendedFilm } from './recommend.ts'

/** The films a shelf keeps, and the first page the home opens on. */
const SHELF_MAX = 100
const SHELF_PAGE = 12
const BET_SHELF_SIZE = 5
/** The sizes of a page `shelfPage` serves. */
export const SHELF_PAGE_SIZES: ReadonlyArray<number> = [12, 24]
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
  /** Its name in the address (`/prateleiras/pra-rir`, #1479). */
  readonly slug: string
  /** Its first page. */
  readonly films: ReadonlyArray<RecommendedFilm>
  /** How many films it keeps, up to `SHELF_MAX`. */
  readonly total: number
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

/** Her shelves with every film each keeps, as the cache holds them. */
type FullShelves = Shelves

export interface ShelfPageRequest extends ShelvesRequest {
  /** The shelf's `slug`. */
  readonly shelf: string
  /** How many films come before the page: the last page's `next`. */
  readonly cursor?: number
  /** 12 (the default) or 24. */
  readonly size?: number
}

export interface ShelfPage {
  readonly person: string
  readonly shelf: Omit<Shelf, 'films'>
  readonly films: ReadonlyArray<RecommendedFilm>
  /** The next page's cursor; null on the last. */
  readonly next: number | null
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
    /** `session` keys the films of today's Session: a Session opened or
     * redone since asks for the shelves again. */
    readonly get: (
      person: string,
      date: string,
      session: string,
    ) => FullShelves | undefined
    /** Keeps `shelves`, and forgets every other day's. */
    readonly set: (shelves: FullShelves, session: string) => void
    /** Drops hers: what she changed shows before the day ends. */
    readonly forget: (person: string) => void
  }
>()('@filmes/engine/recommendation/ShelfCache') {
  static readonly layer: Layer.Layer<ShelfCache> = Layer.effect(
    ShelfCache,
    Effect.sync(() => {
      const kept = new Map<
        string,
        { readonly shelves: FullShelves; readonly session: string }
      >()
      return ShelfCache.of({
        get: (person, date, session) => {
          const found = kept.get(person)
          return found?.shelves.date === date && found.session === session
            ? found.shelves
            : undefined
        },
        set: (shelves, session) => {
          for (const [person, old] of kept)
            if (old.shelves.date !== shelves.date) kept.delete(person)
          kept.set(shelves.person, { shelves, session })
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
const moodsOf = (
  person: string,
  sessions: ReadonlyArray<SessionSummary>,
): ShelvesEffect<ReadonlyArray<string>> =>
  Effect.gen(function* () {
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

const attends = (session: SessionSummary, person: string) =>
  Array.isArray(session.attendees) && session.attendees.includes(person)

/** The films of the Session Hoje shows today: her latest open Session of
 * today, its list and its Hoje é este. */
const todaySessionFilms = (
  person: string,
  sessions: ReadonlyArray<SessionSummary>,
  today: string,
): ReadonlyArray<string> => {
  const open = sessions.find(
    (s) => s.open && s.date === today && attends(s, person),
  )
  if (open === undefined) return []
  const listed = Array.isArray(open.recommendation) ? open.recommendation : []
  const films = listed.flatMap((film: unknown) => {
    const id = (film as { id?: unknown } | null)?.id
    return typeof id === 'string' ? [id] : []
  })
  return open.tonight === null ? films : [open.tonight, ...films]
}

const WATCHLIST = 'SELECT DISTINCT filme_id FROM watchlist WHERE pessoa = ?'

/** Her shelf's films in the Regra's order, without `skip` (the films the
 * page already shows), up to `count` (`SHELF_MAX` when not given). */
const ranked = (
  db: Connection,
  person: string,
  request: ConstraintRequest,
  options: Partial<RankOptions> = {},
  skip: ReadonlySet<string> = new Set(),
): ShelvesEffect<ReadonlyArray<RecommendedFilm>> =>
  Effect.gen(function* () {
    const constraints = yield* readConstraints({ ...request, unseen: true })
    const count = options.count ?? SHELF_MAX
    const out = yield* rank(db, {
      attendees: [person],
      constraints,
      ...options,
      count: count + skip.size,
    })
    return out.films.filter((film) => !skip.has(film.id)).slice(0, count)
  })

/** Her watchlist's films among the Candidates. */
const watchlistShelf = (
  db: Connection,
  person: string,
  skip: ReadonlySet<string>,
) =>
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
      skip,
    )
  })

const capitalized = (name: string) =>
  name.charAt(0).toLocaleUpperCase('pt-BR') + name.slice(1)

/** The films of a shelf's first page. */
const firstPage = (key: ShelfKey) =>
  key === 'bet' ? BET_SHELF_SIZE : SHELF_PAGE

const slugOf = (key: ShelfKey, mood?: string) =>
  key === 'for_you'
    ? 'para-voce'
    : key === 'watchlist'
      ? 'da-sua-lista'
      : key === 'bet'
        ? 'aposta'
        : searchKey(mood ?? '').replaceAll(' ', '-')

/** Her shelves in the page's order; `shown` starts with the films of
 * today's Session and grows with each shelf's first page. */
const shelvesIn = (
  db: Connection,
  person: string,
  moods: ReadonlyArray<string>,
  shown: Set<string>,
  stored: StoredSet | undefined,
): ShelvesEffect<ReadonlyArray<Shelf>> =>
  Effect.gen(function* () {
    const all: Shelf[] = []
    const add = (shelf: Omit<Shelf, 'slug' | 'total'>) => {
      all.push({
        ...shelf,
        slug: slugOf(shelf.key, shelf.mood),
        total: shelf.films.length,
      })
      for (const film of shelf.films.slice(0, firstPage(shelf.key)))
        shown.add(film.id)
    }
    add({
      key: 'for_you',
      title: 'Para você',
      films: yield* ranked(db, person, {}),
    })
    for (const mood of moods)
      add({
        key: 'mood',
        title: capitalized(mood),
        mood,
        films: yield* ranked(
          db,
          person,
          { onlyMoods: [mood] },
          { moods: [mood] },
          shown,
        ),
      })
    add({
      key: 'watchlist',
      title: 'Da sua lista',
      films: yield* watchlistShelf(db, person, shown),
    })
    add({
      key: 'bet',
      title: 'Aposta',
      films: yield* ranked(
        db,
        person,
        {},
        {
          bestBets: true,
          ...(stored !== undefined && { storedPredictions: stored.films }),
        },
        shown,
      ),
    })
    return all.filter((shelf) => shelf.films.length > 0)
  })

const compute = (
  person: string,
  date: string,
  sessions: ReadonlyArray<SessionSummary>,
  sessionFilms: ReadonlyArray<string>,
): ShelvesEffect<FullShelves> =>
  Effect.gen(function* () {
    const moods = yield* moodsOf(person, sessions)
    // The Aposta reads her stored Notas previstas when fresh (#1703).
    const stored = yield* freshPredictions(person)
    const shelves = yield* (yield* Sqlite).read((db) =>
      shelvesIn(db, person, moods, new Set(sessionFilms), stored),
    )
    const warnings = [...new Set(yield* (yield* Run).warnings)]
    return { person, date, shelves, warnings }
  })

/** Her shelves with every film, from the cache when computed today with
 * the same films in today's Session. */
const fullShelves = (request: ShelvesRequest): ShelvesEffect<FullShelves> =>
  Effect.gen(function* () {
    const { slug } = yield* resolvePerson(request.person)
    const { today } = yield* Run
    const { sessions } = yield* listSessions
    const sessionFilms = todaySessionFilms(slug, sessions, today)
    const key = sessionFilms.join(' ')
    const cache = yield* ShelfCache
    const cached = cache.get(slug, today, key)
    if (cached !== undefined) return cached
    const computed = yield* compute(slug, today, sessions, sessionFilms)
    cache.set(computed, key)
    return computed
  })

/** Each cached day's first pages, made once: the same shelves twice. */
const firstPages = new WeakMap<FullShelves, Shelves>()

/** Her shelves, each with its first page. */
export const shelves = (
  request: ShelvesRequest,
): Effect.Effect<Shelves, EngineError | SqliteError, EngineServices | Run> =>
  Effect.map(fullShelves(request), (out) => {
    const kept = firstPages.get(out)
    if (kept !== undefined) return kept
    const first = {
      ...out,
      shelves: out.shelves.map((shelf) => ({
        ...shelf,
        films: shelf.films.slice(0, firstPage(shelf.key)),
      })),
    }
    firstPages.set(out, first)
    return first
  })

/** A page of one of her shelves (#1479), from `cursor` on, in the order
 * of `shelves`: its first page with `cursor` 0 and `size` 12 is the row
 * the home opens on. A shelf she has none of today is `not_found`. */
export const shelfPage = (
  request: ShelfPageRequest,
): Effect.Effect<ShelfPage, EngineError | SqliteError, EngineServices | Run> =>
  Effect.gen(function* () {
    const size = request.size ?? SHELF_PAGE
    const cursor = request.cursor ?? 0
    if (!SHELF_PAGE_SIZES.includes(size))
      return yield* engineError(
        'invalid_usage',
        'Uma página de Prateleira tem 12 ou 24 filmes.',
      )
    if (!Number.isInteger(cursor) || cursor < 0 || cursor > SHELF_MAX)
      return yield* engineError(
        'invalid_usage',
        `O cursor vai de 0 a ${SHELF_MAX}.`,
      )
    const out = yield* fullShelves(request)
    const found = out.shelves.find((s) => s.slug === request.shelf)
    if (found === undefined)
      return yield* engineError('not_found', 'Esta Prateleira não existe hoje.')
    const { films, ...shelf } = found
    const end = cursor + size
    return {
      person: out.person,
      shelf,
      films: films.slice(cursor, end),
      next: end < films.length ? end : null,
    }
  })
