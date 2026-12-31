import { Context, Effect } from 'effect'

// A sync of a connected service reads the same documents in each of its steps, and most steps change none of them. Of a
// large account they have some megabytes: parsing them each time was most of the sync's CPU (Falha 134).

interface Parsed {
  readonly text: string
  readonly value: unknown
}

const Read = Context.Reference<Map<string, Parsed> | null>(
  '@filmes/engine/ReadOnce',
  { defaultValue: () => null },
)

/** `parse` of the document at `path`, once for each text it has while a
 * `readingOnce` runs; every time outside one. Whoever asks again gets the same
 * value, so nobody may change it in place. */
export const parsedOnce = <A, E, R>(
  path: string,
  text: string,
  parse: Effect.Effect<A, E, R>,
): Effect.Effect<A, E, R> =>
  Effect.flatMap(Read, (read) => {
    if (read === null) return parse
    const known = read.get(path)
    // Each path has one reader, so its value is of the type that reader gave.
    if (known?.text === text) return Effect.succeed(known.value as A)
    return Effect.tap(parse, (value) =>
      Effect.sync(() => void read.set(path, { text, value })),
    )
  })

/** Runs `effect` keeping what each document said, until it ends. */
export const readingOnce = <A, E, R>(effect: Effect.Effect<A, E, R>) =>
  Effect.suspend(() => Effect.provideService(effect, Read, new Map()))
