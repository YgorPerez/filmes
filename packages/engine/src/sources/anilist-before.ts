import { Clock, Effect, Schema } from 'effect'
import { DataStore, ENGINE_AUTHOR } from '../data/DataStore.ts'
import { engineError } from '../runtime/EngineError.ts'

// What her AniList had of an entry that the agreement cannot say (#4198): the exact score that a Nota of the Finder's replaced,
// and how far she was before the Finder moved her on. `connected-services/<slug>/anilist-before.json` keeps it for the 30
// days of the undo (`imports/service-undo.ts`). Progress goes down only by it: back over what the Finder wrote, never over hers.

const KEPT_MS = 30 * 86_400_000

const Before = Schema.Struct({
  /** Her score there, finer than a Nota. */
  raw: Schema.optionalKey(Schema.Int),
  /** The Finder took her from one episode to the other. */
  progress: Schema.optionalKey(
    Schema.Struct({ from: Schema.Int, to: Schema.Int }),
  ),
  /** And the list of the entry with it; null where it was in none. */
  status: Schema.optionalKey(
    Schema.Struct({ from: Schema.NullOr(Schema.String), to: Schema.String }),
  ),
  time: Schema.Finite,
})
export type Before = typeof Before.Type
const BeforeFile = Schema.Struct({
  until: Schema.Finite,
  /** By the number of the anime there. */
  entries: Schema.Record(Schema.String, Before),
})

export const beforePath = (slug: string) =>
  `connected-services/${slug}/anilist-before.json`

const decode = Schema.decodeUnknownEffect(Schema.fromJsonString(BeforeFile))

const readFile = Effect.fnUntraced(function* (path: string) {
  const body = yield* (yield* DataStore).read(path)
  if (body === null) return null
  return yield* Effect.mapError(decode(body), () =>
    engineError('invalid_data', 'registro do AniList inválido'),
  )
})

export const readBefore = Effect.fnUntraced(function* (slug: string) {
  const file = yield* readFile(beforePath(slug))
  const now = yield* Clock.currentTimeMillis
  return new Map(
    Object.entries(file?.entries ?? {}).filter(
      ([, { time }]) => now < time + KEPT_MS,
    ),
  )
})

export const writeBefore = Effect.fnUntraced(function* (
  slug: string,
  entries: ReadonlyMap<string, Before>,
) {
  const store = yield* DataStore
  const until = Math.max(...[...entries.values()].map(({ time }) => time))
  yield* store.transactionFiles(
    { author: ENGINE_AUTHOR, message: `sync anilist ${slug}` },
    () =>
      store.write(
        beforePath(slug),
        JSON.stringify({
          until: until + KEPT_MS,
          entries: Object.fromEntries(entries),
        }) + '\n',
      ),
  )
})

/** Whether nothing of the file at `path` counts any more. */
export const beforeIsOver = Effect.fnUntraced(function* (
  path: string,
  now: number,
) {
  const file = yield* readFile(path)
  return file !== null && now >= file.until
})
