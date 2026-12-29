import { type TitleNames, NameReader } from '../catalog/title-names.ts'
import { withMarkdown } from '../data/DataStore.ts'
import {
  type StoredSet,
  freshPredictions,
  PredictionJobs,
} from '../catalog/predicted.ts'
import { Context, Effect, Layer } from 'effect'
import { resolvePerson } from '../people/people.ts'
import type { Person } from '../people/Person.ts'
import type { EngineServices, Outcome } from '../runtime/Engine.ts'
import { type EngineError, engineError } from '../runtime/EngineError.ts'
import type { ClassIndRating } from '../catalog/credits.ts'
import { type HomeKey, RestartStore } from '../runtime/RestartStore.ts'
import { Run } from '../runtime/Run.ts'
import { searchKey } from '../catalog/title.ts'
import { listSessions, type SessionSummary } from '../sessions/directory.ts'
import {
  readerTitleNames,
  Sqlite,
  type Connection,
  type SqliteError,
} from '../sqlite/Sqlite.ts'
import { resolveMoods } from './preferences.ts'
import { shelfRanker, type RecommendedFilm, rank } from './ranking.ts'
import { recommend } from './recommend.ts'
import { createHash } from 'node:crypto'
import {
  allowedTitles,
  type ChildLimit,
  profileLimit,
} from '../households/child-limit.ts'
import { visible } from '../households/households.ts'
import type { TitleKind } from './candidates.ts'
import { readConstraints, type ConstraintRequest } from './constraints/index.ts'
import { stillFitting } from './still-fitting.ts'
import { filmReason, type FilmReason } from './reason.ts'
import { soloReasonTitle } from './header.ts'

// The Prateleiras [shelves] (#653): what one Pessoa can browse outside a Session. Each shelf is a Recomendação with
// her alone as Presente and `unseen` on, up to `SHELF_MAX` films, through the same `rank` as any other (no second
// ranking). `shelves` gives each shelf's first page, the row the home opens on (`SHELF_PAGE` films, the Aposta
// `BET_SHELF_SIZE`); `shelfPage` the rest, a page at a time, in the same order (#1479):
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
// Below Para você, each shelf skips the films the first pages above it already show, in the page's order, and the
// films of the Session Hoje shows today (her latest open Session of today), and fills up from the next ones in its
// order (#1418). Para você keeps its own top.
//
// Her Vetos hold; no Session's Restrições do. A shelf with no film is left out. Computed on request and kept in
// memory for the day (`Run.today`), per Pessoa, her settings (Como o app escolhe) and the films of today's
// Session, by `ShelfCache`; nothing is written. The app hands the computation to a worker thread (`HomeJobs`,
// #2795), so it never holds the event loop.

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
    /** `basis` is what shows before the day ends: her settings and the
     * films of today's Session. Shelves computed on another are not hers
     * any more, even when that computation ends after the change. */
    readonly get: (
      person: string,
      date: string,
      basis: string,
    ) => FullShelves | undefined
    /** The Pessoa's shelves of `date`, on any basis. */
    readonly of: (person: string, date: string) => BasedShelves | undefined
    /** Keeps `shelves`, and forgets every other day's. */
    readonly set: (based: BasedShelves) => void
    /** The last home made on `date` for `whose` (`last-home.ts`). */
    readonly lastHome: (whose: string, date: string) => KeptHome | undefined
    /** Keeps it, and forgets every other day's. */
    readonly keepLast: (whose: string, date: string, home: KeptHome) => void
  }
>()('@filmes/engine/recommendation/ShelfCache') {
  static readonly layer: Layer.Layer<ShelfCache> = Layer.effect(
    ShelfCache,
    Effect.sync(() => {
      const kept = new Map<string, BasedShelves>()
      const homes = new Map<
        string,
        { readonly date: string; readonly home: KeptHome }
      >()
      return ShelfCache.of({
        get: (person, date, basis) => {
          const found = kept.get(person)
          return found?.shelves.date === date && found.basis === basis
            ? found.shelves
            : undefined
        },
        of: (person, date) => {
          const found = kept.get(person)
          return found?.shelves.date === date ? found : undefined
        },
        set: (based) => {
          const { person, date } = based.shelves
          for (const [other, old] of kept)
            if (old.shelves.date !== date) kept.delete(other)
          kept.set(person, based)
        },
        lastHome: (whose, date) => {
          const found = homes.get(whose)
          return found?.date === date ? found.home : undefined
        },
        keepLast: (whose, date, home) => {
          for (const [other, old] of homes)
            if (old.date !== date) homes.delete(other)
          homes.set(whose, { date, home })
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
    const ranked = yield* shelfRanker(db, person, moods, SHELF_MAX)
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
      films: yield* ranked('for_you', new Set()),
    })
    for (const mood of moods)
      add({
        key: 'mood',
        title: capitalized(mood),
        mood,
        films: yield* ranked('mood', shown, mood),
      })
    add({
      key: 'watchlist',
      title: 'Da sua lista',
      films: yield* ranked('watchlist', shown),
    })
    add({
      key: 'bet',
      title: 'Aposta',
      films: yield* ranked('bet', shown, undefined, stored?.films),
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

/** What the home asks of a worker thread (#2795). */
export interface HomeJobRequest {
  /** Her slug. */
  readonly person: string
  /** Her Prateleiras, with every film each keeps. */
  readonly shelves: boolean
  /** The Séries para você, up to the age rating of the group's limit. */
  readonly shows: { readonly maxRating?: ClassIndRating } | null
  /** The names of a title whoever sees the home reads (#4187). */
  readonly titleNames: TitleNames
}

/** The shelves of a Pessoa and what they were computed on. */
export interface BasedShelves {
  readonly shelves: FullShelves
  readonly basis: string
  /** The part of `basis` she chose (`choicesOf`). */
  readonly choices: string
}

/** What was asked of the job; null is a part that was not. */
export interface HomeJobResult {
  readonly shelves: BasedShelves | null
  readonly shows: ReadonlyArray<RecommendedFilm> | null
  /** A source did not answer: the result is not to be kept. */
  readonly sourceFailed: boolean
  /** Her stored Notas previstas are stale: a new run is due. */
  readonly stalePredictions: boolean
}

/** Who computes the home's rows: the app's worker thread. `null` (a script,
 * the tests, the worker itself) computes them in the call. */
export const HomeJobs = Context.Reference<
  ((request: HomeJobRequest) => Promise<Outcome<HomeJobResult>>) | null
>('@filmes/engine/recommendation/HomeJobs', { defaultValue: () => null })

/** Hands `request` to the worker and keeps the shelves it gives. */
const askJob = (
  jobs: NonNullable<typeof HomeJobs.Service>,
  request: HomeJobRequest,
) =>
  Effect.gen(function* () {
    const outcome = yield* Effect.promise(() => jobs(request))
    if (outcome.exitCode !== 0) {
      const { code, message, reason } = outcome.output.error
      return yield* engineError(code, message, reason)
    }
    const { shelves, sourceFailed, stalePredictions } = outcome.output
    if (shelves !== null) (yield* ShelfCache).set(shelves)
    if (sourceFailed) yield* (yield* Run).disableSource('home job', 'failed')
    if (stalePredictions) (yield* PredictionJobs)?.(request.person)
    return outcome.output
  })

/** Her shelves, and whether they were computed for this very call. */
interface FoundShelves {
  readonly based: BasedShelves
  readonly fresh: boolean
}

/** What of hers no old row can be filtered by: how the app chooses for her,
 * and the names of a title she reads. */
export const choicesOf = (
  { settings, adjustments }: Pick<Person, 'settings' | 'adjustments'>,
  names: TitleNames,
) => JSON.stringify([settings, adjustments, names])

/** The films of today's Session, as each shelf below Para você skips them. */
export const sessionFilmsNow = (person: string) =>
  Effect.gen(function* () {
    const { sessions } = yield* listSessions
    return todaySessionFilms(person, sessions, (yield* Run).today)
  })

/** Her shelves with every film, from the cache when computed today with
 * the same settings and the same films in today's Session. */
const basedShelves = (request: ShelvesRequest): ShelvesEffect<FoundShelves> =>
  withMarkdown(
    ['sessions', 'people'],
    Effect.gen(function* () {
      const viewer = yield* resolvePerson(request.person)
      const { slug } = viewer
      const { today } = yield* Run
      const { sessions } = yield* listSessions
      const sessionFilms = todaySessionFilms(slug, sessions, today)
      // Read from the same documents as the shelves, so the two agree.
      const names = yield* readerTitleNames
      const choices = choicesOf(viewer, names)
      const basis = JSON.stringify([choices, sessionFilms])
      const cache = yield* ShelfCache
      const cached = cache.get(slug, today, basis)
      if (cached !== undefined)
        return { based: { shelves: cached, basis, choices }, fresh: false }
      const jobs = yield* HomeJobs
      if (jobs !== null) {
        const asked = {
          person: slug,
          shelves: true,
          shows: null,
          titleNames: names,
        }
        const { shelves } = yield* askJob(jobs, asked)
        if (shelves !== null) return { based: shelves, fresh: true }
      }
      const computed = yield* compute(slug, today, sessions, sessionFilms)
      const based = { shelves: computed, basis, choices }
      cache.set(based)
      return { based, fresh: true }
    }),
  )

/** Ones kept from before are shown as they fit her now (#5151). */
const fullShelves = (request: ShelvesRequest): ShelvesEffect<FullShelves> =>
  Effect.flatMap(basedShelves(request), ({ based, fresh }) =>
    fresh ? Effect.succeed(based.shelves) : currentShelves(based.shelves),
  )

/** `out` without the titles that no longer belong in it. Those that move up to
 * a first page leave the shelves below it, as when they were made. */
export const currentShelves = (
  out: FullShelves,
  sessionFilms: ReadonlyArray<string> = [],
): ShelvesEffect<FullShelves> =>
  Effect.gen(function* () {
    const shown = new Set(sessionFilms)
    const fitting = yield* stillFitting(out.person, out.shelves)
    if (shown.size === 0 && fitting.every((row, at) => row === out.shelves[at]))
      return out
    return {
      ...out,
      shelves: fitting.flatMap((shelf) => {
        const films =
          shelf.key === 'for_you'
            ? shelf.films
            : shelf.films.filter((film) => !shown.has(film.id))
        for (const film of films.slice(0, firstPage(shelf.key)))
          shown.add(film.id)
        return films.length ? [{ ...shelf, films, total: films.length }] : []
      }),
    }
  })

/** The films of the Séries para você row. */
const SHOWS = 12

const rankShows = (person: string, maxRating: ClassIndRating | undefined) =>
  Effect.map(
    recommend({
      attendees: [person],
      unseen: true,
      count: SHOWS,
      kind: 'show',
      ...(maxRating !== undefined && { filters: { maxAgeRating: maxRating } }),
    }),
    ({ films }) => films,
  )

/** What outlives a restart of a home (`RestartStore`, #3429) and serves while
 * the next is made (`last-home.ts`): the shows, and the shelves with every film
 * when the day has them. */
export interface KeptHome {
  /** What the shows were ranked by (`choicesOf`). */
  readonly choices: string
  readonly shows: ReadonlyArray<RecommendedFilm>
  readonly shelves: BasedShelves | undefined
}

/** The shows kept before a restart under `key`; her shelves, kept with them,
 * serve the day again. */
const showsBefore = (person: string, key: HomeKey) =>
  Effect.gen(function* () {
    const { today } = yield* Run
    const kept = yield* (yield* RestartStore).home(today, key)
    if (kept === undefined) return undefined
    const { shows, shelves } = kept as KeptHome
    const cache = yield* ShelfCache
    if (shelves && cache.of(person, today) === undefined) cache.set(shelves)
    return shows
  })

/** The shows from the worker, and whether they may outlive a restart: not
 * without a source's answer, nor on stale Notas previstas, whose new run
 * the next start reads. */
const askShows = (
  jobs: NonNullable<typeof HomeJobs.Service>,
  person: string,
  maxRating: ClassIndRating | undefined,
) =>
  Effect.gen(function* () {
    const { today } = yield* Run
    const { shows, sourceFailed, stalePredictions } = yield* askJob(jobs, {
      person,
      shelves: (yield* ShelfCache).of(person, today) === undefined,
      shows: maxRating === undefined ? {} : { maxRating },
      titleNames: yield* readerTitleNames,
    })
    return { shows: shows ?? [], lasting: !sourceFailed && !stalePredictions }
  })

/** Whose Séries para você, and how they are kept. */
interface SuggestedShowsRequest {
  /** Her slug. */
  readonly person: string
  readonly maxRating?: ClassIndRating | undefined
  /** What she chose when this was asked (`choicesOf`). */
  readonly choices: string
  readonly key?: HomeKey | undefined
}

/** The Séries para você of a Pessoa. The job that ranks them
 * brings her Prateleiras along when the day has none yet, so the home's
 * first load costs one thread and reads her taste once (#2795). With
 * `key`, which names all they read, the ones the app made before a restart
 * come back, and her Prateleiras with them. */
export const suggestedShows = ({
  person,
  maxRating,
  choices,
  key,
}: SuggestedShowsRequest): ShelvesEffect<ReadonlyArray<RecommendedFilm>> =>
  Effect.gen(function* () {
    const jobs = yield* HomeJobs
    if (jobs === null) return yield* rankShows(person, maxRating)
    if (key === undefined)
      return (yield* askShows(jobs, person, maxRating)).shows
    const before = yield* showsBefore(person, key)
    if (before !== undefined) return before
    const { shows, lasting } = yield* askShows(jobs, person, maxRating)
    if (lasting) {
      const { today } = yield* Run
      const shelves = (yield* ShelfCache).of(person, today)
      const home: KeptHome = { choices, shows, shelves }
      yield* (yield* RestartStore).keepHome(today, key, home)
    }
    return shows
  })

/** What the worker runs for `HomeJobs`. `stalePredictions` says, at the
 * end, whether the run found her stored Notas previstas stale. */
export const homeJob = (
  request: HomeJobRequest,
  stalePredictions: () => boolean,
): ShelvesEffect<HomeJobResult> =>
  Effect.gen(function* () {
    const { person, shows } = request
    const found = request.shelves ? yield* basedShelves({ person }) : null
    const ranked = shows ? yield* rankShows(person, shows.maxRating) : null
    // Only the source's id and the kind of its failure.
    const failures = [...(yield* (yield* Run).failures)]
    if (failures.length > 0)
      yield* Effect.logWarning(
        `home: made without ${failures.map((of) => of.join(' ')).join(', ')}`,
      )
    return {
      shelves: found?.based ?? null,
      shows: ranked,
      sourceFailed: (yield* (yield* Run).missedByFailure) > 0,
      stalePredictions: stalePredictions(),
    }
  }).pipe(Effect.provideService(NameReader, request.titleNames))

/** Each cached day's first pages, made once: the same shelves twice. */
const firstPages = new WeakMap<FullShelves, Shelves>()

export const firstShelfPages = (out: FullShelves): Shelves => ({
  ...out,
  shelves: out.shelves.map((shelf) => ({
    ...shelf,
    films: shelf.films.slice(0, firstPage(shelf.key)),
  })),
})

/** Her shelves, each with its first page. */
export const shelves = (
  request: ShelvesRequest,
): Effect.Effect<Shelves, EngineError | SqliteError, EngineServices | Run> =>
  Effect.map(fullShelves(request), (out) => {
    const kept = firstPages.get(out)
    if (kept !== undefined) return kept
    const first = firstShelfPages(out)
    firstPages.set(out, first)
    return first
  })

/** Apply the profile or group's limit before counting or slicing any page. */
const eligibleShelves = (
  request: ShelvesRequest,
  limit: ChildLimit,
): ShelvesEffect<FullShelves> =>
  Effect.flatMap(fullShelves(request), (out) => withinLimit(out, limit))

export const withinLimit = (
  out: FullShelves,
  limit: ChildLimit,
): ShelvesEffect<FullShelves> =>
  Effect.gen(function* () {
    const ids = out.shelves.flatMap((shelf) => shelf.films.map((f) => f.id))
    const kept = yield* allowedTitles([...new Set(ids)], limit.maxRating)
    return {
      ...out,
      shelves: out.shelves.flatMap((shelf) => {
        const films = shelf.films.filter((film) => kept.has(film.id))
        return films.length ? [{ ...shelf, films, total: films.length }] : []
      }),
    }
  })

/** Fill the first page from the rest of each eligible shelf (#1957). */
export const allowedShelves = (
  request: ShelvesRequest,
  limit: ChildLimit,
): ShelvesEffect<Shelves> =>
  Effect.map(eligibleShelves(request, limit), firstShelfPages)

const validCursor = (cursor: number) =>
  Number.isInteger(cursor) && cursor >= 0 && cursor <= SHELF_MAX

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
    if (!validCursor(cursor))
      return yield* engineError(
        'invalid_usage',
        `O cursor vai de 0 a ${SHELF_MAX}.`,
      )
    const viewer = yield* resolvePerson(request.person)
    const limit = profileLimit(viewer, (yield* Run).today)
    const out = limit
      ? yield* eligibleShelves(request, limit)
      : yield* fullShelves(request)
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

// The Dica [tip] (#1179, map #1173): one film for one Pessoa outside a Session. It is the Recomendação with her
// alone as Presente and `unseen` on, as a Prateleira is (her Vetos hold), with what she asked: films or Séries de
// TV, one Clima (it pulls the order and, when it has films of its own, keeps only those) and where to watch, by the
// Só o que temos rule (`only_ours`): some services, or a Casa's Serviços with its Coleção.
//
// One film is drawn among the first `TIP_POOL` positions as Surpreenda-me draws (`sessions/surprise.ts`): position
// k weighs 1/k. The draw is seeded by her slug, Hoje and the films already drawn (`after`), never by the clock: the
// same question gives the same film on the same day, "Outra" (with the drawn film added to `after`) never repeats
// one, and nothing is written: no Session, no Fato.

/** How many of the first positions the draw is among. */
export const TIP_POOL = 12

export interface TipRequest {
  /** Slug, name or nickname, or "dono". */
  readonly person: string
  /** Films when absent. */
  readonly kind?: TitleKind
  /** Only the anime of that kind (#3189). */
  readonly anime?: boolean
  /** One Clima's name; none is "tanto faz". */
  readonly mood?: string
  /** The services (TMDB provider ids) the film must be on. */
  readonly services?: ReadonlyArray<number>
  /** A Casa (slug) she is in: its Serviços and its Coleção, in place of
   * `services`. */
  readonly household?: string
  /** The films already drawn in this visit, in any order. */
  readonly after?: ReadonlyArray<string>
}

export interface Tip {
  /** Her slug. */
  readonly person: string
  /** The day the draw is of. */
  readonly date: string
  /** The drawn film as the Recomendação gives it; null when nothing
   * passed, or "Outra" drew them all. */
  readonly film: RecommendedFilm | null
  /** The film's Motivo, or null when no line of hers reads as one. */
  readonly reason: FilmReason | null
  /** The Motivo as its title says it to her (#1348): "Porque você gosta
   * de X" only when her line for it lets it, else the link alone
   * ("Dirigido por X"); null with no Motivo. */
  readonly reasonTitle: string | null
  /** How many films "Outra" may still draw after this one. */
  readonly left: number
  readonly warnings: ReadonlyArray<string>
}

type TipEffect<A> = Effect.Effect<
  A,
  EngineError | SqliteError,
  EngineServices | Run
>

/** A uniform in [0, 1) from 48 bits of the key's SHA-256. */
const uniform = (key: string): number =>
  createHash('sha256').update(key).digest().readUIntBE(0, 6) / 2 ** 48

/** The film of `films` (each at its position) drawn at `u` in [0, 1),
 * position k weighing 1/k. */
const pick = (
  films: ReadonlyArray<RecommendedFilm>,
  u: number,
): RecommendedFilm => {
  const total = films.reduce((sum, film) => sum + 1 / film.position, 0)
  let edge = u * total
  for (const film of films) {
    edge -= 1 / film.position
    if (edge < 0) return film
  }
  return films.at(-1)!
}

/** Where to watch, as Só o que temos takes it. */
const where = (
  request: TipRequest,
  person: string,
): TipEffect<Pick<ConstraintRequest, 'onlyOurs'>> =>
  Effect.gen(function* () {
    const services = request.services ?? []
    if (request.household === undefined)
      return services.length === 0 ? {} : { onlyOurs: { services } }
    if (services.length > 0)
      return yield* engineError(
        'invalid_usage',
        'a Dica é nos Serviços de uma Casa ou em `services`, não nos dois',
      )
    const dono = yield* resolvePerson('dono')
    const household = yield* visible(request.household, dono)
    if (!household.members.includes(person))
      return yield* engineError(
        'unknown_household',
        `nenhuma Casa '${request.household}'`,
      )
    return {
      onlyOurs: { services: household.services, household: household.slug },
    }
  })

/** The Clima asked: it pulls the order, and one with films of its own
 * keeps only them (a Clima of popularity takes nothing out). */
const moodOf = (name: string | undefined) =>
  Effect.gen(function* () {
    if (name === undefined) return { request: {}, moods: [] as string[] }
    const { moods, warnings } = yield* resolveMoods([name])
    const mood = moods[0]
    if (mood === undefined)
      return yield* engineError('invalid_usage', warnings[0] ?? name)
    return {
      request: mood.popularity === null ? { onlyMoods: [mood.name] } : {},
      moods: [mood.name],
    }
  })

/** The first `TIP_POOL` films of her Recomendação for what she asked. */
const pool = (
  request: TipRequest,
  person: string,
): TipEffect<ReadonlyArray<RecommendedFilm>> =>
  Effect.gen(function* () {
    const mood = yield* moodOf(request.mood)
    const constraints = yield* readConstraints({
      ...mood.request,
      ...(yield* where(request, person)),
      unseen: true,
      anime: request.anime,
    })
    const out = yield* (yield* Sqlite).read((db) =>
      rank(db, {
        attendees: [person],
        count: TIP_POOL,
        constraints,
        moods: mood.moods,
        ...(request.kind !== undefined && { kind: request.kind }),
      }),
    )
    return out.films
  })

/** One film for her, drawn among the first of her Recomendação without
 * the films of `after`. */
export const tip = (request: TipRequest): TipEffect<Tip> =>
  Effect.gen(function* () {
    const { slug } = yield* resolvePerson(request.person)
    const run = yield* Run
    const drawn = new Set(request.after ?? [])
    const films = (yield* pool(request, slug)).filter((f) => !drawn.has(f.id))
    const seed = [slug, run.today, ...[...drawn].sort()].join('\u0000')
    const film = films.length === 0 ? null : pick(films, uniform(seed))
    const reason = film === null ? null : filmReason(film.evidence)
    return {
      person: slug,
      date: run.today,
      film,
      reason,
      reasonTitle:
        reason === null || film === null
          ? null
          : soloReasonTitle(
              reason,
              (film.evidence[slug] ?? []).map((line) => ({
                ...line,
                against: line.contribution < 0,
              })),
            ),
      left: Math.max(films.length - 1, 0),
      warnings: [...new Set(yield* run.warnings)],
    }
  })
