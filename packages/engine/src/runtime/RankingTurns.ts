import { Context, Deferred, Effect, Exit } from 'effect'

// Who has the thread when a Recomendação prepared ahead (#4542) meets one somebody waits for (#4540). The process has one
// thread, so a preparation that went on beside an open took as much of it as the open did. Now it steps aside at the
// points where the ranking gives the event loop a turn anyway (#2632), for as long as an awaited ranking has work to do.
//
// It never holds anybody: the moment someone asks for the list it is preparing, it goes on, and an awaited ranking that
// is itself waiting for a source has no work to do. At those points it holds a reader of the pool, which opens another
// for who asks, with no transaction, no lock and no question to a source.

/** For how many awaited rankings one preparation steps aside. After them it
 * goes on beside the rest, so steady opens delay it and never stop it. */
const MOST_LET_PAST = 5

/** An awaited ranking, and how many sources it waits for now. */
interface Awaited {
  readonly asked: () => void
  readonly answered: () => void
}

/** The awaited ranking the effect is part of, if any. */
const AwaitedRanking = Context.Reference<Awaited | null>(
  '@filmes/engine/runtime/AwaitedRanking',
  { defaultValue: () => null },
)

/** What a preparation does at each turn; `null` in any other effect. */
const SteppingAside = Context.Reference<Effect.Effect<void> | null>(
  '@filmes/engine/runtime/SteppingAside',
  { defaultValue: () => null },
)

/** One preparation, before it starts. */
export interface Preparation {
  /** Its ranking, stepping aside for the awaited ones. */
  readonly run: <A, E, R>(
    ranking: Effect.Effect<A, E, R>,
  ) => Effect.Effect<A, E, R>
  /** Someone waits for it now: it steps aside no more. */
  readonly hurry: () => void
}

/** The awaited rankings with work to do now, and when that changes. */
const workingRankings = () => {
  const working = new Set<object>()
  let change: Deferred.Deferred<void> | undefined
  const changed = () => {
    if (change !== undefined) Deferred.doneUnsafe(change, Exit.void)
    change = undefined
  }
  /** One more starts. */
  const enter = () => {
    const ranking = {}
    let questions = 0
    // A question it started may end after it (Tmdb's background reads).
    let left = false
    const work = (going: boolean) => {
      if (going && !left) working.add(ranking)
      else working.delete(ranking)
      changed()
    }
    work(true)
    return {
      asked: () => {
        questions += 1
        if (questions === 1) work(false)
      },
      answered: () => {
        questions -= 1
        if (questions === 0) work(true)
      },
      leave: () => {
        left = true
        work(false)
      },
    }
  }
  return {
    working: working as ReadonlySet<object>,
    enter,
    changed,
    nextChange: () => (change ??= Deferred.makeUnsafe<void>()),
  }
}

/** A preparation that steps aside for `rankings`. */
const preparationBeside = ({
  working,
  changed,
  nextChange,
}: ReturnType<typeof workingRankings>): Preparation => {
  const letPast = new Set<object>()
  let hurried = false
  const mustWait = () => {
    for (const ranking of working) letPast.add(ranking)
    if (letPast.size > MOST_LET_PAST) hurried = true
    return !hurried && working.size > 0
  }
  // Looks and starts to wait in one step, or a change between the two would
  // be missed.
  const stepAside: Effect.Effect<void> = Effect.suspend(() =>
    mustWait()
      ? Effect.andThen(Deferred.await(nextChange()), stepAside)
      : Effect.void,
  )
  return {
    run: Effect.provideService(SteppingAside, stepAside),
    hurry: () => {
      hurried = true
      changed()
    },
  }
}

export const makeRankingTurns = () => {
  const rankings = workingRankings()
  return {
    /** `ranking`, which somebody waits for. */
    awaited: <A, E, R>(ranking: Effect.Effect<A, E, R>) =>
      Effect.acquireUseRelease(
        Effect.sync(rankings.enter),
        (turn) => Effect.provideService(ranking, AwaitedRanking, turn),
        (turn) => Effect.sync(turn.leave),
      ),
    preparation: () => preparationBeside(rankings),
  }
}

/** Gives the event loop a turn in the middle of a ranking; a preparation also
 * lets the awaited rankings go first. */
export const giveTurn = Effect.flatMap(SteppingAside, (stepAside) =>
  stepAside === null
    ? Effect.yieldNow
    : Effect.andThen(Effect.yieldNow, stepAside),
)

/** `question` to a source: the awaited ranking that asks it has no work to do
 * until the answer. */
export const awaitingAnswer = <A, E, R>(
  question: Effect.Effect<A, E, R>,
): Effect.Effect<A, E, R> =>
  Effect.flatMap(AwaitedRanking, (ranking) =>
    ranking === null
      ? question
      : Effect.acquireUseRelease(
          Effect.sync(ranking.asked),
          () => question,
          () => Effect.sync(ranking.answered),
        ),
  )
