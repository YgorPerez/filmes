import { Effect } from 'effect'
import { pyStrip } from '../compat/text.ts'
import type { EngineServices } from '../runtime/Engine.ts'
import {
  Environment,
  engineError,
  type EngineError,
} from '../runtime/EngineError.ts'
import { Run } from '../runtime/Run.ts'
import { householdListFilms } from '../households/households.ts'
import { Sqlite, type Connection, type SqliteError } from '../sqlite/Sqlite.ts'
import { resolveAttendees, type TitleKind } from './candidates.ts'
import type { Constraint } from './constraints.ts'
import { readConstraints, type ConstraintRequest } from './constraints/index.ts'
import type { Rule, RuleName } from './preferences.ts'
import type { Regenerate } from './kept.ts'
import type { Panel } from './programs.ts'
import {
  rank,
  nominationRefusals,
  type RankOptions,
  type Recommendation,
  type RefusedNomination,
} from './ranking.ts'
/** A recommendation request, as an edge (the MCP, the app) gives it. The Restrições it asks for are its
 * `ConstraintRequest` fields (`maxDuration`, `since`...). */
export interface RecommendRequest extends ConstraintRequest {
  /** Slugs, names or nicknames, or "dono"; an item may hold several
   * separated by commas. */
  readonly attendees: ReadonlyArray<string>
  /** How many films; `[recommendation] size` when absent. */
  readonly count?: number
  /** `default` unless `by` is given, then `by`. */
  readonly rule?: RuleName
  /** With the `by` rule, the Pessoa whose taste orders. */
  readonly by?: string
  readonly moods?: ReadonlyArray<string>
  /** A step (1 to 5) per slider of the Painel (#481); a slider left out
   * is at its default step. */
  readonly panel?: Panel
  /** Restrições already built, after the ones the fields ask for. */
  readonly constraints?: ReadonlyArray<Constraint>
  /** The Aposta's draws (#178); a Session gives its id. Without it, no
   * bet. */
  readonly seed?: string
  /** Films or Séries de TV, never both (#512); films when absent. */
  readonly kind?: TitleKind
  /** The slug of the Casa the Session is of (#489): its Lista da Casa
   * (#502) pulls the order, and its Sessions make the Satisfação window
   * (#492). A redo gives its Session's. */
  readonly household?: string
}

const resolveRule = (
  db: Connection,
  request: RecommendRequest,
  attendees: ReadonlyArray<string>,
): Effect.Effect<Rule, EngineError | SqliteError> =>
  Effect.gen(function* () {
    const name = request.rule ?? (request.by ? 'by' : 'default')
    if (name !== 'by') {
      if (request.by)
        return yield* engineError(
          'invalid_usage',
          `--de só vale com --regra de, não com --regra ${name}`,
        )
      return { name }
    }
    if (!request.by)
      return yield* engineError(
        'invalid_usage',
        '--regra de precisa de --de com a Pessoa cujo gosto ordena',
      )
    const [person = ''] = yield* resolveAttendees(db, [request.by])
    if (!attendees.includes(person))
      return yield* engineError(
        'invalid_usage',
        `--de ${request.by}: ${person} não está entre os Presentes`,
      )
    return { name: 'by', person }
  })

/** `recomendar` without the Session: the Presentes resolved, the Regra
 * checked, and the ranked films with their Evidence. */
export const recommend = (
  request: RecommendRequest,
): Effect.Effect<
  Recommendation,
  EngineError | SqliteError,
  EngineServices | Run
> =>
  recommendAsked(request).pipe(
    Effect.map(({ recommendation }) => recommendation),
  )

/** How many films the request asks for; `invalid_usage` below 1. */
export const requestCount = (
  request: Pick<RecommendRequest, 'count'>,
): Effect.Effect<number, EngineError, Environment> =>
  Effect.gen(function* () {
    const { weights } = yield* Environment
    const count = request.count ?? weights.recommendation.size
    if (count < 1)
      return yield* engineError(
        'invalid_usage',
        '--quantos precisa ser 1 ou mais',
      )
    return count
  })

type RankedRequest = RecommendRequest &
  Pick<RankOptions, 'refillMoods' | 'relax' | 'recordRemoved' | 'directorCap'>

type SeedOf = (
  db: Connection,
  attendees: ReadonlyArray<string>,
) => Effect.Effect<string, EngineError | SqliteError, EngineServices | Run>

/** `rankRequest` on a connection the caller holds: the replay of the
 * Sessions (#553) ranks on the TEMP views of its own read. */
export const rankRequestOn = (
  db: Connection,
  request: RankedRequest,
  count: number,
  asked: ReadonlyArray<Constraint>,
  regenerate?: Regenerate,
  seedOf?: SeedOf,
): Effect.Effect<
  Recommendation,
  EngineError | SqliteError,
  EngineServices | Run
> =>
  Effect.flatMap(
    rankOptionsOf(db, request, count, asked, regenerate, seedOf),
    (options) => rank(db, options),
  )

/** Why each nominated film of `regenerate` would not enter (#1077), for
 * a request whose count and Restrições are already read. */
export const nominationRefusalsRequest = (
  request: RankedRequest,
  count: number,
  asked: ReadonlyArray<Constraint>,
  regenerate: Regenerate,
): Effect.Effect<
  ReadonlyArray<RefusedNomination>,
  EngineError | SqliteError,
  EngineServices | Run
> =>
  Effect.gen(function* () {
    return yield* (yield* Sqlite).read((db) =>
      Effect.flatMap(
        rankOptionsOf(db, request, count, asked, regenerate),
        (options) => nominationRefusals(db, options),
      ),
    )
  })

/** The `rank` options of a request: the Presentes resolved, the Regra
 * checked, the Aposta's seed. */
const rankOptionsOf = (
  db: Connection,
  request: RankedRequest,
  count: number,
  asked: ReadonlyArray<Constraint>,
  regenerate?: Regenerate,
  seedOf?: SeedOf,
): Effect.Effect<
  RankOptions,
  EngineError | SqliteError,
  EngineServices | Run
> =>
  Effect.gen(function* () {
    const names = request.attendees
      .flatMap((item) => item.split(','))
      .filter((name) => pyStrip(name) !== '')
    const householdList =
      request.household === undefined
        ? undefined
        : yield* householdListFilms(request.household)
    const attendees = yield* resolveAttendees(db, names)
    const rule = yield* resolveRule(db, request, attendees)
    const seed =
      request.seed ??
      (seedOf === undefined ? undefined : yield* seedOf(db, attendees))
    return {
      attendees,
      count,
      rule,
      constraints: asked,
      moods: request.moods ?? [],
      ...(request.tags !== undefined && { tags: request.tags }),
      ...(request.panel !== undefined && { panel: request.panel }),
      ...(request.refillMoods !== undefined && {
        refillMoods: request.refillMoods,
      }),
      ...(request.relax && { relax: true }),
      ...(request.directorCap && { directorCap: true }),
      ...(request.recordRemoved && { recordRemoved: true }),
      ...(request.kind !== undefined && { kind: request.kind }),
      ...(regenerate !== undefined && { regenerate }),
      ...(seed !== undefined && { seed }),
      ...(request.session != null && { session: request.session }),
      ...(householdList !== undefined && { householdList }),
      ...(request.household !== undefined && {
        household: request.household,
      }),
    } satisfies RankOptions
  })

/** The ranking of a request whose count and Restrições are already read:
 * the Presentes resolved, the Regra checked, then `rank`. `seedOf` gives
 * the Aposta's seed from the Presentes when the request has none. */
export const rankRequest = (
  request: RankedRequest,
  count: number,
  asked: ReadonlyArray<Constraint>,
  regenerate?: Regenerate,
  seedOf?: SeedOf,
): Effect.Effect<
  Recommendation,
  EngineError | SqliteError,
  EngineServices | Run
> =>
  Effect.gen(function* () {
    return yield* (yield* Sqlite).read((db) =>
      rankRequestOn(db, request, count, asked, regenerate, seedOf),
    )
  })

/** `recommend`, with the Restrições it applied: the same values, so what
 * they learnt while evaluating (the similar's reference titles) reaches
 * the Session (Python's `_contexto` reads them after `recomendar`). */
const recommendAsked = (
  request: RecommendRequest,
): Effect.Effect<
  {
    readonly recommendation: Recommendation
    readonly asked: ReadonlyArray<Constraint>
  },
  EngineError | SqliteError,
  EngineServices | Run
> =>
  Effect.gen(function* () {
    const count = yield* requestCount(request)
    const asked = [
      ...(yield* readConstraints(request)),
      ...(request.constraints ?? []),
    ]
    const recommendation = yield* rankRequest(request, count, asked)
    return { recommendation, asked }
  })
