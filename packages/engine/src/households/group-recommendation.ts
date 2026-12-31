import { Cause, Clock, Context, Effect } from 'effect'
import { usesDiscovery } from '../catalog/anime-discovery.ts'
import { resolvePerson } from '../people/people.ts'
import type { Recommendation } from '../recommendation/ranking.ts'
import {
  recommend,
  type RecommendRequest,
} from '../recommendation/recommend.ts'
import { BackgroundReads } from '../runtime/BackgroundReads.ts'
import type { Outcome } from '../runtime/Engine.ts'
import { engineError } from '../runtime/EngineError.ts'
import {
  readyRead,
  ResultCache,
  Run,
  sharedKey,
  sharedRead,
} from '../runtime/Run.ts'
import { Timing } from '../runtime/timing.ts'
import { Sqlite } from '../sqlite/Sqlite.ts'
import {
  digestWithoutPlayback,
  homeBehind,
  INCOMPLETE_MS,
  failureKind,
  notMade,
} from './home-titles.ts'

// The Recomendação a group's Explorar lists (Falha 134). It takes the VPS some 4 s of its one thread, and took them at
// each opening. Now it is made in the worker thread while the group is still being chosen, and kept until what someone
// likes, the Casa or the Catálogo changes. A Sessão does not drop it, or the one just opened would: the kept list
// answers, and a new one is made behind.

/** A group's request; a built Restrição has no key to be kept by. */
export type GroupRecommendationRequest = Omit<RecommendRequest, 'constraints'>

export interface GroupJobResult {
  readonly recommendation: Recommendation
  /** A source did not answer: the list serves for a few minutes only. */
  readonly sourceFailed: boolean
}

/** Who makes the lists nobody waits for: the app's worker thread. `null` (a
 * script, the tests, the worker itself) makes them in the call. */
export const GroupJobs = Context.Reference<
  | ((request: GroupRecommendationRequest) => Promise<Outcome<GroupJobResult>>)
  | null
>('@filmes/engine/households/GroupJobs', { defaultValue: () => null })

/** What the worker runs for `GroupJobs`. */
export const groupJob = Effect.fnUntraced(function* (
  request: GroupRecommendationRequest,
) {
  const recommendation = yield* recommend(request)
  const sourceFailed = (yield* (yield* Run).missedByFailure) > 0
  return { recommendation, sourceFailed } satisfies GroupJobResult
})

/** The list from the worker, when there is one. */
const fromJob = Effect.fnUntraced(function* (
  request: GroupRecommendationRequest,
) {
  const jobs = yield* GroupJobs
  if (jobs === null) return yield* recommend(request)
  const outcome = yield* Effect.promise(() => jobs(request))
  if (outcome.exitCode !== 0) {
    const { code, message, reason } = outcome.output.error
    return yield* engineError(code, message, reason)
  }
  if (outcome.output.sourceFailed)
    yield* (yield* Run).disableSource('group job', 'failed')
  return outcome.output.recommendation
})

const NAME = 'groupRecommendation'

/** The Sessions as they are now: what a kept list may lack. */
const sessionsNow = Effect.flatMap(Sqlite, (sqlite) =>
  sqlite.versionFor({ sessions: true, households: false }),
)

/** A list by `ranking`, with the Sessions it was made from. */
const madeBy = <E, R>(ranking: Effect.Effect<Recommendation, E, R>) =>
  Effect.gen(function* () {
    const sessions = yield* sessionsNow
    return { recommendation: yield* ranking, sessions }
  })

/** The request, the same whoever of the group is named first, and what its list
 * is kept by. Where someone stopped playing leaves it alone, as in the homes. */
const askedBy = Effect.fnUntraced(function* (
  given: GroupRecommendationRequest,
) {
  const request = { ...given, attendees: given.attendees.toSorted() }
  const people = yield* Effect.forEach(request.attendees, resolvePerson)
  return {
    request,
    input: [request, people.map(digestWithoutPlayback)],
    options: {
      scope: {
        catalog: true,
        outsideDocument: people.map(({ slug }) => slug),
      },
      clone: false,
      incompleteFor: INCOMPLETE_MS,
    },
  } as const
})

/** What these filters read has no version, as in the Galeria. */
const unkept = ({ filters }: GroupRecommendationRequest) =>
  usesDiscovery(filters?.include) || usesDiscovery(filters?.exclude)

/** Makes the list again and puts it in the kept one's place. */
const replace = Effect.fnUntraced(function* (
  given: GroupRecommendationRequest,
) {
  const { request, input, options } = yield* askedBy(given)
  const key = yield* sharedKey(NAME, input, options)
  const made = yield* madeBy(fromJob(request))
  const failed = (yield* (yield* Run).missedByFailure) > 0
  const now = yield* Clock.currentTimeMillis
  ;(yield* ResultCache).set(key, made, {
    clone: false,
    ...(failed && { until: now + INCOMPLETE_MS }),
  })
})

/** Starts to make the list again and does not wait. */
const replaceBehind = Effect.fnUntraced(function* (
  request: GroupRecommendationRequest,
) {
  yield* (yield* BackgroundReads).startAside(
    `group:${JSON.stringify(request)}`,
    homeBehind(replace(request)).pipe(
      Effect.as({ value: undefined, complete: true }),
      Effect.catchCause((cause) =>
        Cause.hasInterruptsOnly(cause)
          ? Effect.interrupt
          : Effect.as(notMade("a group's Explorar", failureKind(cause)), {
              value: undefined,
              complete: false,
            }),
      ),
      // Its own request: she had her answer.
      Effect.provide(Run.layer),
      Effect.provideService(Timing, null),
    ),
  )
})

/** The Recomendação a group's Explorar lists: the one kept or a new one. */
export const groupRecommendation = Effect.fnUntraced(function* (
  given: GroupRecommendationRequest,
) {
  if (unkept(given)) return yield* recommend(given)
  const { request, input, options } = yield* askedBy(given)
  const { recommendation, sessions } = yield* sharedRead(
    NAME,
    input,
    madeBy(recommend(request)),
    options,
  )
  if (sessions !== (yield* sessionsNow)) yield* replaceBehind(request)
  return recommendation
})

/** Makes that list before anyone asks, unless there is one, and does not wait.
 * Whoever opens Explorar meanwhile makes her own: this one may still be in line
 * behind a home, which takes longer than the list. */
export const prepareGroupRecommendation = Effect.fnUntraced(function* (
  given: GroupRecommendationRequest,
) {
  if (unkept(given)) return
  const { request, input, options } = yield* askedBy(given)
  if ((yield* readyRead(NAME, input, options)) === undefined)
    yield* replaceBehind(request)
})
