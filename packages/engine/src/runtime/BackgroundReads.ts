import {
  Cause,
  Clock,
  Context,
  Deferred,
  Effect,
  Exit,
  Layer,
  Semaphore,
} from 'effect'

// The reads of a source that nobody should wait for (spec #4076): a page answers with what it has, and one read for
// everyone goes on in the background. It outlives the request that started it, and ends with the engine. Those that
// nobody waits for go one at a time: the server has one core.

/** The longest a read goes on, so one that hangs does not hold the next. */
const LONGEST = '10 minutes'

/** How long a read that did not get everything waits to be started again by a
 * page: a source that is out is not asked at each one. */
const RETRY_MS = 5 * 60_000

/** What a read got, and whether it is all there was to get. */
export interface BackgroundRead<A> {
  readonly value: A
  readonly complete: boolean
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
    /** Starts `read` and does not wait; nothing while one of `key` runs, or for
     * `RETRY_MS` after one that did not get everything. */
    readonly start: <A, R>(
      key: string,
      read: Effect.Effect<BackgroundRead<A>, never, R>,
    ) => Effect.Effect<void, never, R>
  }
>()('@filmes/engine/runtime/BackgroundReads') {
  static readonly layer: Layer.Layer<BackgroundReads> = Layer.effect(
    BackgroundReads,
    Effect.gen(function* () {
      const scope = yield* Effect.scope
      const oneAtATime = yield* Semaphore.make(1)
      const running = new Map<
        string,
        Deferred.Deferred<BackgroundRead<unknown> | undefined>
      >()
      const failedAt = new Map<string, number>()

      const settle = (
        key: string,
        done: Deferred.Deferred<BackgroundRead<unknown> | undefined>,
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
            const done = Deferred.makeUnsafe<
              BackgroundRead<unknown> | undefined
            >()
            running.set(key, done)
            const limited = Effect.timeout(read, LONGEST)
            yield* (inTurn ? oneAtATime.withPermit(limited) : limited).pipe(
              Effect.onExit((exit) => settle(key, done, exit)),
              Effect.catchCause((cause) =>
                // The engine closed: nothing went wrong.
                Cause.hasInterruptsOnly(cause)
                  ? Effect.void
                  : Effect.logWarning(
                      `Background read ${key} did not end`,
                      cause,
                    ),
              ),
              Effect.forkIn(scope),
            )
            return done
          }),
        )

      return BackgroundReads.of({
        wait: <A, R>(
          key: string,
          read: Effect.Effect<BackgroundRead<A>, never, R>,
        ) =>
          Effect.flatMap(
            share(key, read, false),
            Deferred.await,
          ) as Effect.Effect<BackgroundRead<A> | undefined, never, R>,
        start: (key, read) =>
          Effect.gen(function* () {
            const failed = failedAt.get(key)
            const now = yield* Clock.currentTimeMillis
            if (failed !== undefined && now - failed < RETRY_MS) return
            yield* share(key, read, true)
          }),
      })
    }),
  )
}
