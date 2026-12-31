import {
  Cause,
  Clock,
  Context,
  Deferred,
  Duration,
  Effect,
  Exit,
  Layer,
  Option,
  Semaphore,
} from 'effect'
import { engineError } from './EngineError.ts'

// The reads of a source that nobody should wait for (spec #4076): a page answers with what it has, and one read for
// everyone goes on in the background. It outlives the request that started it, and ends with the engine. Those that
// nobody waits for go one at a time: the server has one core.

/** The longest a read goes on, so one that hangs does not hold the next. */
const LONGEST = '10 minutes'

/** How long a read that did not get everything waits to be started again by a
 * page: a source that is out is not asked at each one. */
const RETRY_MS = 5 * 60_000

/** How many questions such a read has going at once: half of a page's
 * (`ON_DEMAND_CONCURRENCY`), since there are pages to answer meanwhile. */
export const BACKGROUND_CONCURRENCY = 4

/** What a read got, and whether it is all there was to get. */
interface BackgroundRead<A> {
  readonly value: A
  readonly complete: boolean
}

type Done = Deferred.Deferred<BackgroundRead<unknown> | undefined>

/** The reads going on, one per key, and when each last came short. */
const sharedReads = Effect.gen(function* () {
  const scope = yield* Effect.scope
  const oneAtATime = yield* Semaphore.make(1)
  const running = new Map<string, Done>()
  const failedAt = new Map<string, number>()

  const settle = (
    key: string,
    done: Done,
    exit: Exit.Exit<BackgroundRead<unknown>, unknown>,
  ) =>
    Effect.gen(function* () {
      const read = Exit.isSuccess(exit) ? exit.value : undefined
      if (read?.complete) failedAt.delete(key)
      else failedAt.set(key, yield* Clock.currentTimeMillis)
      running.delete(key)
      yield* Deferred.succeed(done, read)
    })

  const share = <A, R>(
    key: string,
    read: Effect.Effect<BackgroundRead<A>, never, R>,
    inTurn: boolean,
  ) =>
    // The read is forked before anyone may interrupt who asked for it.
    Effect.uninterruptible(
      Effect.gen(function* () {
        const there = running.get(key)
        if (there !== undefined) return there
        const done = Deferred.makeUnsafe<BackgroundRead<unknown> | undefined>()
        running.set(key, done)
        const limited = Effect.timeout(read, LONGEST)
        yield* (inTurn ? oneAtATime.withPermit(limited) : limited).pipe(
          Effect.onExit((exit) => settle(key, done, exit)),
          Effect.catchCause((cause) =>
            // The engine closed: nothing went wrong.
            Cause.hasInterruptsOnly(cause)
              ? Effect.void
              : Effect.logWarning(
                  // Without whose it is, which may follow the name.
                  `Background read ${key.split(':')[0]} did not end`,
                  cause,
                ),
          ),
          Effect.forkIn(scope),
        )
        return done
      }),
    )

  const failedLately = (key: string) =>
    Effect.map(Clock.currentTimeMillis, (now) => {
      const failed = failedAt.get(key)
      return failed !== undefined && now - failed < RETRY_MS
    })
  return { share, failedLately, isRunning: (key: string) => running.has(key) }
})

type Share = <A, R>(
  key: string,
  read: Effect.Effect<BackgroundRead<A>, never, R>,
  inTurn: boolean,
) => Effect.Effect<Done, never, R>

/** The wait with a limit; it knows the keys whose last read was late. */
const limitedWait = (share: Share) => {
  const slow = new Set<string>()
  return <A, R>(
    key: string,
    longest: Duration.Input,
    read: Effect.Effect<BackgroundRead<A>, never, R>,
  ) =>
    Effect.gen(function* () {
      const timed = Effect.map(Effect.timed(read), ([took, value]) => {
        if (
          Duration.isLessThanOrEqualTo(took, Duration.fromInputUnsafe(longest))
        )
          slow.delete(key)
        return value
      })
      const done = yield* share(key, timed, false)
      const came = slow.has(key)
        ? Option.none()
        : yield* Effect.timeoutOption(Deferred.await(done), longest)
      if (Option.isSome(came))
        return came.value as BackgroundRead<A> | undefined
      slow.add(key)
      return 'late' as const
    })
}

/** The wait that is worth it once: nobody after the first waits for a read that
 * was late, until it ends, nor for one that failed lately. */
const waitOnce = ({
  share,
  failedLately,
  isRunning,
}: Effect.Success<typeof sharedReads>) => {
  const late = new Set<string>()
  return <A, R>(
    key: string,
    longest: Duration.Input,
    read: Effect.Effect<BackgroundRead<A>, never, R>,
  ) =>
    Effect.gen(function* () {
      if (late.has(key) && isRunning(key)) return 'late' as const
      late.delete(key)
      if (yield* failedLately(key)) return undefined
      const done = yield* share(key, read, false)
      const came = yield* Effect.timeoutOption(Deferred.await(done), longest)
      if (Option.isSome(came))
        return came.value as BackgroundRead<A> | undefined
      late.add(key)
      return 'late' as const
    })
}

export class BackgroundReads extends Context.Service<
  BackgroundReads,
  {
    /** Runs `read`, or waits for the one of `key` already running: `undefined`
     * when it broke or took too long. */
    readonly wait: <A, R>(
      key: string,
      read: Effect.Effect<BackgroundRead<A>, never, R>,
    ) => Effect.Effect<BackgroundRead<A> | undefined, never, R>
    /** As `wait`, but for `longest` at most: then it is `late`, and the read
     * goes on. One whose last read was late is not waited for at all, until a
     * read of it is quick again. */
    readonly waitUpTo: <A, R>(
      key: string,
      longest: Duration.Input,
      read: Effect.Effect<BackgroundRead<A>, never, R>,
    ) => Effect.Effect<BackgroundRead<A> | 'late' | undefined, never, R>
    /** As `waitUpTo`, for a read whose answer is kept: once a late one ends,
     * the next who asks waits again. One that did not get everything is not
     * asked again for `RETRY_MS`, and is `undefined` meanwhile. */
    readonly waitOnce: <A, R>(
      key: string,
      longest: Duration.Input,
      read: Effect.Effect<BackgroundRead<A>, never, R>,
    ) => Effect.Effect<BackgroundRead<A> | 'late' | undefined, never, R>
    /** Starts `read` and does not wait; nothing while one of `key` runs, or for
     * `RETRY_MS` after one that did not get everything. */
    readonly start: <A, R>(
      key: string,
      read: Effect.Effect<BackgroundRead<A>, never, R>,
    ) => Effect.Effect<void, never, R>
    /** As `start`, but not behind the reads of the sources: for work that
     * takes turns of its own. */
    readonly startAside: <A, R>(
      key: string,
      read: Effect.Effect<BackgroundRead<A>, never, R>,
    ) => Effect.Effect<void, never, R>
  }
>()('@filmes/engine/runtime/BackgroundReads') {
  static readonly layer: Layer.Layer<BackgroundReads> = Layer.effect(
    BackgroundReads,
    Effect.map(sharedReads, (reads) => {
      const { share, failedLately } = reads
      const starting =
        (inTurn: boolean) =>
        <A, R>(key: string, read: Effect.Effect<BackgroundRead<A>, never, R>) =>
          Effect.flatMap(failedLately(key), (lately) =>
            lately ? Effect.void : Effect.asVoid(share(key, read, inTurn)),
          )
      return {
        wait: <A, R>(
          key: string,
          read: Effect.Effect<BackgroundRead<A>, never, R>,
        ) =>
          Effect.flatMap(
            share(key, read, false),
            Deferred.await,
          ) as Effect.Effect<BackgroundRead<A> | undefined, never, R>,
        waitUpTo: limitedWait(share),
        waitOnce: waitOnce(reads),
        start: starting(true),
        startAside: starting(false),
      }
    }),
  )
}

/** Runs `effect`, or takes the end of the one of `key` already running: two who
 * ask at once start one. It goes on when who asked goes away. */
export const oneAtOnce = <A, E, R>(
  key: string,
  effect: Effect.Effect<A, E, R>,
) =>
  Effect.gen(function* () {
    const read = yield* (yield* BackgroundReads).wait(key, withEnd(effect))
    return read === undefined
      ? yield* engineError('source_unavailable', 'o pedido não terminou')
      : yield* read.value
  })

/** `effect` as a read whose value is how it ended. Who takes it may have
 * nowhere to say it broke, so the log says so here, by its kind alone: the text
 * may be of whose read it is. */
export const withEnd = <A, E, R>(effect: Effect.Effect<A, E, R>) =>
  effect.pipe(
    Effect.tapDefect((defect) =>
      Effect.logError(
        'Background read broke',
        defect instanceof Error ? defect.name : typeof defect,
      ),
    ),
    Effect.exit,
    Effect.map((value) => ({ value, complete: Exit.isSuccess(value) })),
  )
