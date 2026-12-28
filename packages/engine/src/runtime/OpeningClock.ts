import { Cause, Context, Effect, Exit } from 'effect'
import { EngineError, type ErrorCode } from './EngineError.ts'
import { awaitingAnswer } from './RankingTurns.ts'

// How long each stage of opening a new Session took, or of preparing its Recomendação (#4541, spec #4540). The edge
// passes `onOpening` to `engine.run(op, { onOpening })` and gets one record per open or preparation; without it, nothing
// is measured. A record says whose it was to nobody: fixed names, times and one count, never a Pessoa, a Conta, a
// Session, the request's words, a title or an error's own text.
//
// The time goes to one place at a time, so nothing is counted twice: to the stage going on, as its own work or, while a
// source it asked has not answered, as `sourceMs`; to `restMs` when no stage is on. The process has one thread, so a
// stage's time also has what other requests ran meanwhile.

/** What an open goes through:
 * - `request`: reading the request, the Casa, the Presentes and the Restrições;
 * - `trakt`: the Presentes' Trakt, read and kept;
 * - `sharing`: looking for the list among the prepared ones, copying and
 *   keeping it;
 * - `waiting`: for the list another request is computing;
 * - `candidates`: the Candidatos, after the Vetos and the Restrições;
 * - `signals`: what each signal says of them;
 * - `order`: the Regra, the critics and the places;
 * - `wording`: the header, the Evidência and the reasons of each film;
 * - `writing`: the Session, with the wait for the write lock. */
type OpeningStage =
  | 'request'
  | 'trakt'
  | 'sharing'
  | 'waiting'
  | 'candidates'
  | 'signals'
  | 'order'
  | 'wording'
  | 'writing'

/** How the list came: computed here, waited for from the request that was
 * computing it, or found ready; `none` when it did not get that far. */
type ListOrigin = 'computed' | 'waited' | 'reused' | 'none'

export interface OpeningTimes {
  readonly kind: 'open' | 'prepare'
  readonly list: ListOrigin
  /** `ok`, `interrupted`, or the code of the error it failed with. */
  readonly ended: 'ok' | 'interrupted' | ErrorCode
  readonly totalMs: number
  /** The stages it went through, in the order they began. */
  readonly stages: ReadonlyArray<{
    readonly stage: OpeningStage
    /** Its own work. */
    readonly ms: number
    /** Its wait for the sources it asked, not in `ms`. */
    readonly sourceMs: number
  }>
  /** What no stage explains. */
  readonly restMs: number
  /** How many questions went to a source, beyond what its cache keeps. */
  readonly sourceAsks: number
}

const startClock = () => {
  const began = performance.now()
  const spent = new Map<OpeningStage, { ms: number; sourceMs: number }>()
  let last = began
  let restMs = 0
  let current: OpeningStage | undefined
  let pending = 0
  let sourceAsks = 0
  let list: ListOrigin = 'none'

  /** Gives the time since the last change to what was going on. */
  const settle = () => {
    const now = performance.now()
    const took = now - last
    last = now
    const stage = current === undefined ? undefined : spent.get(current)
    if (stage === undefined) restMs += took
    else if (pending > 0) stage.sourceMs += took
    else stage.ms += took
  }
  return {
    /** Goes to `stage`; gives the one it was at. */
    enter: (stage: OpeningStage | undefined) => {
      settle()
      const before = current
      current = stage
      if (stage !== undefined && !spent.has(stage))
        spent.set(stage, { ms: 0, sourceMs: 0 })
      return before
    },
    asked: (questions: number) => {
      settle()
      pending += 1
      sourceAsks += questions
    },
    answered: () => {
      settle()
      pending -= 1
    },
    listCame: (how: ListOrigin) => {
      list = how
    },
    end: (
      kind: OpeningTimes['kind'],
      ended: OpeningTimes['ended'],
    ): OpeningTimes => {
      settle()
      return {
        kind,
        list,
        ended,
        totalMs: last - began,
        stages: [...spent].map(([stage, times]) => ({ stage, ...times })),
        restMs,
        sourceAsks,
      }
    },
  }
}

/** Where the request's records go; `null` when nobody listens. */
export const OpeningReport = Context.Reference<
  ((times: OpeningTimes) => void) | null
>('@filmes/engine/runtime/OpeningReport', { defaultValue: () => null })

/** The clock of the open going on; `null` outside one that is measured. */
const OpeningClock = Context.Reference<ReturnType<typeof startClock> | null>(
  '@filmes/engine/runtime/OpeningClock',
  { defaultValue: () => null },
)

const endOf = (exit: Exit.Exit<unknown, unknown>): OpeningTimes['ended'] => {
  if (Exit.isSuccess(exit)) return 'ok'
  if (Cause.hasInterruptsOnly(exit.cause)) return 'interrupted'
  const error = Cause.squash(exit.cause)
  return error instanceof EngineError ? error.code : 'internal'
}

/** `effect`, an open or a preparation, with its record given to who listens,
 * however it ends. */
export const timedOpening = <A, E, R>(
  kind: OpeningTimes['kind'],
  effect: Effect.Effect<A, E, R>,
): Effect.Effect<A, E, R> =>
  Effect.flatMap(OpeningReport, (report) =>
    report === null
      ? effect
      : Effect.suspend(() => {
          const clock = startClock()
          return effect.pipe(
            Effect.provideService(OpeningClock, clock),
            Effect.onExit((exit) =>
              Effect.sync(() => report(clock.end(kind, endOf(exit)))),
            ),
          )
        }),
  )

/** `effect` as `stage` of the open it is part of; the stage before it goes on
 * when it ends. */
export const openingStage = <A, E, R>(
  stage: OpeningStage,
  effect: Effect.Effect<A, E, R>,
): Effect.Effect<A, E, R> =>
  Effect.flatMap(OpeningClock, (clock) =>
    clock === null
      ? effect
      : Effect.suspend(() => {
          const before = clock.enter(stage)
          return Effect.ensuring(
            effect,
            Effect.sync(() => clock.enter(before)),
          )
        }),
  )

/** From here on, the open is at `stage`, until the `openingStage` around it
 * ends. */
export const nextOpeningStage = (stage: OpeningStage) =>
  Effect.map(OpeningClock, (clock) => {
    clock?.enter(stage)
  })

/** The open's list comes this way. */
export const listCame = (how: ListOrigin) =>
  Effect.map(OpeningClock, (clock) => {
    clock?.listCame(how)
  })

/** `wait` for a source, its time kept apart from the stage's own work, with
 * how many `questions` it counts for. */
const waitingForSource = <A, E, R>(
  wait: Effect.Effect<A, E, R>,
  questions: number,
): Effect.Effect<A, E, R> =>
  Effect.flatMap(OpeningClock, (clock) =>
    clock === null
      ? wait
      : Effect.suspend(() => {
          clock.asked(questions)
          return Effect.ensuring(wait, Effect.sync(clock.answered))
        }),
  )

/** `question` to a source, its time kept apart from the stage's own work. */
export const askingSource = <A, E, R>(
  question: Effect.Effect<A, E, R>,
): Effect.Effect<A, E, R> => awaitingAnswer(waitingForSource(question, 1))

/** A read an open starts and may leave going: its questions are not the open's,
 * which waits for all of it with `askingSource`. */
export const apartFromOpening = <A, E, R>(
  read: Effect.Effect<A, E, R>,
): Effect.Effect<A, E, R> => Effect.provideService(read, OpeningClock, null)

/** The app's `token` for a source, waited for as the source is: one that
 * expired is asked for again there. It is no question of the count, since
 * most need none. */
export const awaitingToken = <A, E, R>(
  token: Effect.Effect<A, E, R>,
): Effect.Effect<A, E, R> => waitingForSource(token, 0)
