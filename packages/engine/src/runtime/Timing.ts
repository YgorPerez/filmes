// How long the parts of one engine call took (#1085, map #1070): the app
// times each `engine.run` whole (`Server-Timing`, #888), and a call that
// does several heavy things, as the Estatísticas' sections, names each part
// with `timedPart`. The edge that wants them passes `onTiming` to
// `engine.run(op, { onTiming })`; without it, nothing is measured.

import { Context, Duration, Effect } from 'effect'

/** Where a request's part timings go: the name of the part and its
 * milliseconds; `null` when nobody listens. */
export const Timing = Context.Reference<
  ((name: string, ms: number) => void) | null
>('@filmes/engine/runtime/Timing', { defaultValue: () => null })

/** `effect`, its time reported as the part `name` when the request
 * listens. */
export const timedPart = <A, E, R>(
  name: string,
  effect: Effect.Effect<A, E, R>,
): Effect.Effect<A, E, R> =>
  Effect.gen(function* () {
    const report = yield* Timing
    if (report === null) return yield* effect
    const [took, value] = yield* Effect.timed(effect)
    report(name, Duration.toMillis(took))
    return value
  })
