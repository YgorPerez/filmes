// Grade de sementes [seedGrid] (#498, map #455): the tiles of "filmes como
// o de hoje", which the Dono picks as the Parecido's references.
//
// The grid starts from the Presentes' films they like most: their Notas by
// percentile on each one's scale and their watchlist (a film on it counts
// as a Nota at the `moderate` cut), taking turns between the Presentes.
// Each seed is followed by its most similar Candidato (the Parecença) that
// no Presente has seen. The rest, up to 24, are the most-voted Candidatos:
// all of the grid when no Presente has a Nota (the cold start). Only
// Candidatos, after the Presentes' Vetos, ever show. Picking a tile opens
// the 3 most similar Candidatos the grid does not show yet (`expandSeed`).
// The grid is of one kind, films unless it asks for Séries de TV (#531),
// as the Recomendação it seeds. Nothing reads the clock: the same data
// gives the same grid. Its filters (#1582) narrow the Candidatos the grid
// draws from: seen by a Presente or by none of them, IMDb genres, decades.

import { Effect } from 'effect'
import { cachedRead } from '../runtime/ResultCache.ts'
import { compareTuple } from '../compat/compare.ts'
import { ratingPercentile } from '../evidence/ruler.ts'
import { readRatingScale } from '../people/rating-scale.ts'
import { Environment } from '../runtime/Environment.ts'
import { engineError, type EngineError } from '../runtime/EngineError.ts'
import type { Weights } from '../runtime/Weights.ts'
import { num, text } from '../sqlite/row.ts'
import { Sqlite, type Connection, type SqliteError } from '../sqlite/Sqlite.ts'
import { seeAttendeeOptions } from '../sessions/attendee-options.ts'
import { resolveAttendees } from './attendees.ts'
import {
  chooseCandidates,
  type Candidate,
  type TitleKind,
} from './candidates.ts'
import { measure, pairValue } from './similarity.ts'
import { applyVetoes } from './vetoes.ts'

/** How many tiles the grid opens with. */
export const SEED_GRID_SIZE = 24
/** How many picks become the Parecido's references. */
export const SEED_PICKS_MAX = 5
/** How many tiles a picked tile opens. */
export const SEED_EXPANSION = 3

/** Why a tile is in the grid. */
export type SeedTileOrigin =
  | 'picked'
  | 'rating'
  | 'watchlist'
  | 'similar'
  | 'popular'

export interface SeedTile {
  readonly id: string
  readonly title: string
  readonly year: number | null
  readonly origin: SeedTileOrigin
  /** No Presente has seen it ("novo pra vocês"). */
  readonly newToThem: boolean
  /** The tile it is similar to, for `similar`. */
  readonly seedOf?: string
}

export interface SeedGrid {
  readonly tiles: ReadonlyArray<SeedTile>
  readonly maxPicks: number
}

export interface SeedGridRequest {
  /** By name, nickname or slug, as in `recommend`. */
  readonly attendees: ReadonlyArray<string>
  /** The tiles already picked, which lead the grid (at most 5). */
  readonly picked?: ReadonlyArray<string>
  /** Films (the default) or Séries de TV (#531): the tiles are of the
   * kind the Recomendação will be. */
  readonly kind?: TitleKind
  /** What narrows the tiles (#1582); the picked tiles lead regardless. */
  readonly filters?: SeedGridFilters
}

/** The Grade de sementes' filters (#1582), each optional, all together. */
export interface SeedGridFilters {
  /** `seen`: a film some Presente has seen (a Nota or a Já visto);
   * `unseen`: one none of them has. */
  readonly seen?: 'seen' | 'unseen'
  /** IMDb genres as `generos_imdb` names them ("Drama"): any of them. */
  readonly genres?: ReadonlyArray<string>
  /** Decades by their first year (1990): any of them. */
  readonly decades?: ReadonlyArray<number>
}

export interface ExpandSeedRequest {
  readonly attendees: ReadonlyArray<string>
  /** The picked tile. */
  readonly filmId: string
  /** Every film the grid shows now. */
  readonly shown: ReadonlyArray<string>
  /** The grid's kind, as in `SeedGridRequest`. */
  readonly kind?: TitleKind
}

type GridEffect<A> = Effect.Effect<
  A,
  EngineError | SqliteError,
  Environment | Sqlite
>

/** What both operations read: the Candidatos left by the Vetos and what
 * the Presentes have seen. */
interface Pool {
  readonly db: Connection
  readonly weights: Weights
  readonly attendees: ReadonlyArray<string>
  readonly candidates: ReadonlyMap<string, Candidate>
  /** The Candidatos after the Vetos, before the filters: a picked tile
   * leads the grid even when a filter leaves it out. */
  readonly vetted: ReadonlyMap<string, Candidate>
  /** Every Candidato, before the Vetos. */
  readonly eligible: ReadonlyArray<string>
  readonly seen: ReadonlySet<string>
}

const SEEN =
  'SELECT DISTINCT filme_id FROM ja_vistos WHERE pessoa IN (SELECT value FROM json_each(?))'

const IN_GENRES =
  'SELECT DISTINCT filme_id FROM generos_imdb WHERE genero IN (SELECT value FROM json_each(?))'

/** The Candidatos that pass the filters, in their order. */
const filtered = (
  db: Connection,
  candidates: ReadonlyMap<string, Candidate>,
  seen: ReadonlySet<string>,
  filters: SeedGridFilters,
): GridEffect<ReadonlyMap<string, Candidate>> =>
  Effect.gen(function* () {
    const { genres = [], decades = [] } = filters
    const ofGenre =
      genres.length === 0
        ? null
        : new Set(
            (yield* db.all(IN_GENRES, JSON.stringify(genres))).map((row) =>
              text(row, 'filme_id'),
            ),
          )
    const ofDecade = (year: number | null) =>
      decades.length === 0 ||
      (year !== null && decades.some((d) => year >= d && year < d + 10))
    const passes = (film: Candidate) =>
      (filters.seen === undefined ||
        (filters.seen === 'seen') === seen.has(film.id)) &&
      (ofGenre === null || ofGenre.has(film.id)) &&
      ofDecade(film.year)
    return new Map([...candidates].filter(([, film]) => passes(film)))
  })

const openPool = (
  db: Connection,
  names: ReadonlyArray<string>,
  kind: TitleKind,
  filters: SeedGridFilters,
): GridEffect<Pool> =>
  Effect.gen(function* () {
    const { weights } = yield* Environment
    const attendees = yield* resolveAttendees(db, names)
    const eligible = yield* chooseCandidates(db, weights, kind)
    const { remaining } = yield* applyVetoes(db, attendees, eligible, weights)
    const seenRows = yield* db.all(SEEN, JSON.stringify(attendees))
    const seen = new Set(seenRows.map((row) => text(row, 'filme_id')))
    return {
      db,
      weights,
      attendees,
      candidates: yield* filtered(db, remaining, seen, filters),
      vetted: remaining,
      eligible: [...eligible.keys()],
      seen,
    }
  })

const withPool = <A>(
  request: {
    readonly attendees: ReadonlyArray<string>
    readonly kind?: TitleKind
    readonly filters?: SeedGridFilters
  },
  use: (pool: Pool) => GridEffect<A>,
): GridEffect<A> =>
  Effect.gen(function* () {
    const sqlite = yield* Sqlite
    return yield* sqlite.read((db) =>
      Effect.flatMap(
        openPool(
          db,
          request.attendees,
          request.kind ?? 'film',
          request.filters ?? {},
        ),
        use,
      ),
    )
  })

const tileOf = (
  pool: Pool,
  film: Candidate,
  origin: SeedTileOrigin,
  seedOf?: string,
): SeedTile => ({
  id: film.id,
  title: film.title,
  year: film.year,
  origin,
  newToThem: !pool.seen.has(film.id),
  ...(seedOf !== undefined && { seedOf }),
})

/** A seed of one Presente: a film and how much she likes it. */
interface Seed {
  readonly id: string
  readonly origin: 'rating' | 'watchlist'
  readonly percentile: number
  readonly date: string
}

const RATINGS = `SELECT filme_id, nota, data FROM notas_vigentes
  WHERE pessoa = ? AND tipo = 'nota' AND NOT par_a_par`

const WATCHLIST = `SELECT filme_id, max(data) AS data FROM watchlist w WHERE pessoa = ?
  AND NOT EXISTS (SELECT 1 FROM ja_vistos j WHERE j.pessoa = w.pessoa AND j.filme_id = w.filme_id)
  GROUP BY filme_id`

/** Her seeds, the most liked first; on a tie, the latest, then by id. */
const seedsOf = (pool: Pool, person: string): GridEffect<ReadonlyArray<Seed>> =>
  Effect.gen(function* () {
    const { db, weights } = pool
    const scale = yield* readRatingScale(db, person, weights)
    const rated = (yield* db.all(RATINGS, person)).map((row): Seed => ({
      id: text(row, 'filme_id'),
      origin: 'rating',
      percentile: ratingPercentile(scale, num(row, 'nota')),
      date: text(row, 'data'),
    }))
    const listed = (yield* db.all(WATCHLIST, person)).map((row): Seed => ({
      id: text(row, 'filme_id'),
      origin: 'watchlist',
      percentile: weights.rating_percentile.moderate,
      date: text(row, 'data'),
    }))
    return [...rated, ...listed]
      .filter((seed) => pool.candidates.has(seed.id))
      .sort(
        (a, b) =>
          b.percentile - a.percentile ||
          compareTuple([b.date], [a.date]) ||
          compareTuple([a.id], [b.id]),
      )
  })

/** The Presentes' seeds, taking turns, each film once. */
const allSeeds = (pool: Pool): GridEffect<ReadonlyArray<Seed>> =>
  Effect.gen(function* () {
    const lists: Array<ReadonlyArray<Seed>> = []
    for (const person of pool.attendees)
      lists.push(yield* seedsOf(pool, person))
    const longest = Math.max(0, ...lists.map((list) => list.length))
    const seeds = new Map<string, Seed>()
    for (let i = 0; i < longest; i++)
      for (const list of lists) {
        const seed = list[i]
        if (seed !== undefined && !seeds.has(seed.id)) seeds.set(seed.id, seed)
      }
    return [...seeds.values()]
  })

/** The Candidatos of `among` most similar to `reference`, the most similar
 * first; on a tie, by id. Only films with something in common. */
const mostSimilar = (
  pool: Pool,
  reference: string,
  among: ReadonlyArray<string>,
  count: number,
): GridEffect<ReadonlyArray<Candidate>> =>
  Effect.gen(function* () {
    // Nothing to find (the grid of films they have seen): no measuring.
    if (among.length === 0 || count <= 0) return []
    const amongSet = new Set(among)
    const ranked = yield* similarRanking(pool, reference)
    const films: Candidate[] = []
    for (const id of ranked) {
      if (films.length >= count) break
      const film = amongSet.has(id) ? pool.candidates.get(id) : undefined
      if (film !== undefined) films.push(film)
    }
    return films
  })

/** Every Candidato with something in common with `reference`, the most
 * similar first; on a tie, by id. A pair's Parecença does not depend on
 * the other films measured, so the ranking over every Candidato, read
 * once per database file (`Connection.memo`, #888), gives any subset's
 * order: the grid, its redraws and each `expandSeed` measure a seed once. */
const similarRanking = (
  pool: Pool,
  reference: string,
): GridEffect<ReadonlyArray<string>> =>
  pool.db.memo(
    `seed-grid-similar:${reference}`,
    Effect.gen(function* () {
      const { similar, model_tags } = pool.weights
      const pairs = yield* measure(
        pool.db,
        reference,
        similar,
        model_tags,
        pool.eligible,
        { forOrder: true },
      )
      return [...pairs]
        .map(([id, pair]) => [id, pairValue(pair, similar.weight)] as const)
        .sort((a, b) => compareTuple([-a[1], a[0]], [-b[1], b[0]]))
        .map(([id]) => id)
    }),
  )

/** The tiles under construction, each film once. */
class Tiles {
  readonly list: SeedTile[] = []
  readonly ids = new Set<string>()
  readonly pool: Pool
  constructor(pool: Pool) {
    this.pool = pool
  }
  get full(): boolean {
    return this.list.length >= SEED_GRID_SIZE
  }
  add(id: string, origin: SeedTileOrigin, seedOf?: string): boolean {
    const film = (
      origin === 'picked' ? this.pool.vetted : this.pool.candidates
    ).get(id)
    if (film === undefined || this.ids.has(id) || this.full) return false
    this.list.push(tileOf(this.pool, film, origin, seedOf))
    this.ids.add(id)
    return true
  }
  /** The Candidatos no Presente has seen and the grid does not show. */
  unseen(): ReadonlyArray<string> {
    return [...this.pool.candidates.keys()].filter(
      (id) => !this.ids.has(id) && !this.pool.seen.has(id),
    )
  }
}

const addSeed = (tiles: Tiles, seed: Seed): GridEffect<void> =>
  Effect.gen(function* () {
    if (!tiles.add(seed.id, seed.origin)) return
    const [next] = yield* mostSimilar(tiles.pool, seed.id, tiles.unseen(), 1)
    if (next !== undefined) tiles.add(next.id, 'similar', seed.id)
  })

const addPopular = (tiles: Tiles): void => {
  const popular = [...tiles.pool.candidates.values()].sort((a, b) =>
    compareTuple([-a.votes, a.id], [-b.votes, b.id]),
  )
  for (const film of popular) {
    if (tiles.full) return
    tiles.add(film.id, 'popular')
  }
}

const checkPicked = (
  picked: ReadonlyArray<string>,
): Effect.Effect<void, EngineError> =>
  picked.length > SEED_PICKS_MAX
    ? engineError(
        'invalid_usage',
        `a Grade de sementes aceita até ${SEED_PICKS_MAX} filmes escolhidos`,
      )
    : Effect.void

/** The grid for the Presentes, with the picked tiles first. */
const computeSeedGrid = (request: SeedGridRequest): GridEffect<SeedGrid> =>
  Effect.gen(function* () {
    const picked = request.picked ?? []
    yield* checkPicked(picked)
    return yield* withPool(request, (pool) =>
      Effect.gen(function* () {
        const tiles = new Tiles(pool)
        for (const id of picked) tiles.add(id, 'picked')
        for (const seed of yield* allSeeds(pool)) {
          if (tiles.full) break
          yield* addSeed(tiles, seed)
        }
        addPopular(tiles)
        return { tiles: tiles.list, maxPicks: SEED_PICKS_MAX }
      }),
    )
  })

/** The 3 Candidatos most similar to a picked tile that the grid does not
 * show, to go right after it. */
const computeExpandSeed = (
  request: ExpandSeedRequest,
): GridEffect<ReadonlyArray<SeedTile>> =>
  withPool(request, (pool) =>
    Effect.gen(function* () {
      const shown = new Set([...request.shown, request.filmId])
      const among = [...pool.candidates.keys()].filter((id) => !shown.has(id))
      const films = yield* mostSimilar(
        pool,
        request.filmId,
        among,
        SEED_EXPANSION,
      )
      return films.map((film) => tileOf(pool, film, 'similar', request.filmId))
    }),
  )

/** The Pessoas with a seed, the one who rated or listed a film last at the
 * end: the memo lets the least recently used value go first. */
const WITH_SEEDS = `SELECT pessoa FROM (
    SELECT pessoa, data FROM notas_vigentes WHERE tipo = 'nota' AND NOT par_a_par
    UNION ALL SELECT pessoa, data FROM watchlist
  ) GROUP BY pessoa ORDER BY max(data), pessoa`

/** Measures, once after the app starts (#1557), the seeds of each Pessoa
 * with a Nota or a watchlist: her own grid of films. A group's grid takes
 * turns over its members' seeds, the best first, so it mostly reads seeds
 * her own grid already measured (`similarRanking` keeps them by the file),
 * and the first Pedir filme after a restart does not measure them. A
 * Pessoa whose grid fails is skipped. Gives how many grids it made. */
export const warmSeedGrids: GridEffect<number> = Effect.gen(function* () {
  const sqlite = yield* Sqlite
  const people = yield* sqlite.read((db) => db.all(WITH_SEEDS))
  let warmed = 0
  for (const row of people) {
    // Leave a CPU window for incoming requests between grids.
    yield* Effect.sleep(50)
    const grid = computeSeedGrid({ attendees: [text(row, 'pessoa')] })
    if (yield* Effect.isSuccess(grid)) warmed++
  }
  return warmed
})

/** The grid for the Presentes, from the cache of results when the data did
 * not change (#890). */
export const seedGrid = (request: SeedGridRequest) =>
  cachedRead(
    'seedGrid',
    request,
    { perViewer: true },
    Effect.andThen(seeAttendeeOptions, computeSeedGrid(request)),
  )

/** `expandSeed`, from the cache of results when the data did not change
 * (#890). */
export const expandSeed = (request: ExpandSeedRequest) =>
  cachedRead(
    'expandSeed',
    request,
    { perViewer: true },
    Effect.andThen(seeAttendeeOptions, computeExpandSeed(request)),
  )
