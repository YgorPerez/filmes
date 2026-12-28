import { Clock, Effect, Schema } from 'effect'
import { DataStore, ENGINE_AUTHOR } from '../data/DataStore.ts'
import { engineError } from '../runtime/EngineError.ts'
import type { TookBack } from './connected-service.ts'

// What an entry of her AniList had before the Finder wrote there, and what the Finder put in its place (#4198): the agreement
// cannot say the exact score, nor how far she was. The undo puts it back only while the entry has just that
// (`anilist-writes.ts`). `connected-services/<slug>/anilist-before.json` keeps it for the 30 days of the undo
// (`imports/service-undo.ts`).

const KEPT_MS = 30 * 86_400_000

/** `from` is hers, from before the Finder's first write, and no value of the
 * Finder's ever takes its place. `to` is the Finder's last. `was` is what was
 * there right before that one, until AniList answers that it got there: either
 * of them may be there. */
const Count = Schema.Struct({
  from: Schema.Int,
  to: Schema.Int,
  was: Schema.optionalKey(Schema.Int),
})
const Removed = Schema.Struct({
  status: Schema.String,
  raw: Schema.Int,
  progress: Schema.Int,
  /** Each as `anilist-service.ts` reads it: a part of a date too. */
  started: Schema.NullOr(Schema.String),
  finished: Schema.NullOr(Schema.String),
  private: Schema.Boolean,
  hiddenFromStatusLists: Schema.Boolean,
})
export type Removed = typeof Removed.Type
const known = {
  /** The entry's own number: one she took out and added again is another.
   * Absent until AniList answers that the Finder's is there. */
  id: Schema.optionalKey(Schema.Int),
  /** Her exact score there; 0 for none. */
  raw: Schema.optionalKey(Count),
  progress: Schema.optionalKey(Count),
  /** Its list; null before there was an entry. */
  status: Schema.optionalKey(
    Schema.Struct({
      from: Schema.NullOr(Schema.String),
      to: Schema.String,
      was: Schema.optionalKey(Schema.NullOr(Schema.String)),
      /** It moved with the episodes, not by a state of hers. */
      follows: Schema.optionalKey(Schema.Literal(true)),
    }),
  ),
  /** The day it ended: the Finder gives one only to an entry with none. */
  finished: Schema.optionalKey(
    Schema.Struct({
      from: Schema.NullOr(Schema.String),
      to: Schema.NullOr(Schema.String),
      was: Schema.optionalKey(Schema.NullOr(Schema.String)),
    }),
  ),
  /** The day the Finder started an entry that it put there. */
  started: Schema.optionalKey(Schema.String),
  /** The Finder tried to put an entry there, nobody answered, and the one there
   * now is not as it was sent: whose it is nobody knows. It stays, and the undo
   * counts it as left. */
  unsure: Schema.optionalKey(Schema.Literal(true)),
  /** The Finder took the entry out: what she had in it, for the undo to put it
   * there again. One with notes, rewatches or lists of hers never goes
   * (`mediaWrite`). */
  removed: Schema.optionalKey(Removed),
  /** An undo has asked for her score again, and nobody has answered: `raw.from`
   * there is what that one put back. */
  asked: Schema.optionalKey(Schema.Literal(true)),
  time: Schema.Finite,
}
const Values = Schema.Struct({
  raw: Schema.optionalKey(Schema.Int),
  progress: Schema.optionalKey(Schema.Int),
  status: Schema.optionalKey(Schema.String),
})
/** What an undo does to the entry, written before it asks and kept until the
 * agreement has it (`settleTaken`): one cut short at any point says the same as
 * it goes on. */
const TakenEntry = Schema.Struct({
  /** The entry it goes to; null for one that it puts there again. */
  id: Schema.NullOr(Schema.Int),
  /** What it asks for there, and what that takes the place of. Null for an
   * entry that goes. */
  to: Schema.NullOr(Values),
  over: Values,
  /** The Nota that this leaves there, null for none. Absent: her score is not
   * of this undo. */
  nota: Schema.optionalKey(Schema.NullOr(Schema.Int)),
  /** The changes of the entry that it leaves out, by their order. */
  left: Schema.Array(Schema.Int),
  /** What else stays, and the days it empties, which may stay too. */
  stayed: Schema.Int,
  days: Schema.Array(Schema.Literals(['started', 'finished'])),
  /** What there is still to know of the entry after it, as before there was a
   * `taken`. No test needs it: a title is undone in one step, and the file goes
   * with the last one. It is for an entry that two titles of the Finder share,
   * whose second step would else go by what the first has already put back. */
  rest: Schema.NullOr(Schema.Struct(known)),
  /** AniList has answered that it is done. */
  landed: Schema.optionalKey(Schema.Literal(true)),
})
export type TakenEntry = typeof TakenEntry.Type
const Before = Schema.Struct({
  ...known,
  taken: Schema.optionalKey(TakenEntry),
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

/** What an undo did to an entry, with how many of the `days` it was to empty
 * are still there. */
export const tookBackOf = (
  { left, stayed, nota }: TakenEntry,
  days = 0,
): TookBack => ({
  left,
  stayed: stayed + days,
  ...(nota !== undefined && { nota }),
})

/** Without the ones whose 30 days are over, but for what an undo did and the
 * agreement does not have yet. */
export const readBefore = Effect.fnUntraced(function* (slug: string) {
  const file = yield* readFile(beforePath(slug))
  const now = yield* Clock.currentTimeMillis
  return new Map(
    Object.entries(file?.entries ?? {}).filter(
      ([, { time, taken }]) => taken !== undefined || now < time + KEPT_MS,
    ),
  )
})

/** Inside a write of the store that is already open. */
const put = Effect.fnUntraced(function* (
  slug: string,
  entries: ReadonlyMap<string, Before>,
) {
  const store = yield* DataStore
  if (entries.size === 0) return yield* store.remove(beforePath(slug))
  const until = Math.max(...[...entries.values()].map(({ time }) => time))
  yield* store.write(
    beforePath(slug),
    JSON.stringify({
      until: until + KEPT_MS,
      entries: Object.fromEntries(entries),
    }) + '\n',
  )
})

export const writeBefore = Effect.fnUntraced(function* (
  slug: string,
  entries: ReadonlyMap<string, Before>,
) {
  const store = yield* DataStore
  if (entries.size === 0) return yield* store.remove(beforePath(slug))
  yield* store.transactionFiles(
    { author: ENGINE_AUTHOR, message: `sync anilist ${slug}` },
    () => put(slug, entries),
  )
})

/** Lets go of what an undo did, inside the write that puts it in the agreement.
 * What is neither in `settled` nor answered never got there, and is still to be
 * undone. */
export const settleTaken = Effect.fnUntraced(function* (
  slug: string,
  settled: ReadonlySet<string>,
) {
  const book = yield* readBefore(slug)
  let isNew = false
  for (const [media, { taken, ...before }] of book) {
    if (!taken) continue
    isNew = true
    if (!taken.landed && !settled.has(media)) book.set(media, before)
    else if (taken.rest) book.set(media, taken.rest)
    else book.delete(media)
  }
  if (isNew) yield* put(slug, book)
})

/** The 30 days are over: of the entries stay only the ones an undo asked for and
 * nobody answered, and of those only what tells whether it got there. Inside
 * the write that ends the rest. */
export const keepUnanswered = Effect.fnUntraced(function* (slug: string) {
  const book = yield* readBefore(slug)
  const open = [...book].flatMap(([media, { time, taken }]) =>
    taken && !taken.landed
      ? [[media, { time, taken: { ...taken, rest: null } }] as const]
      : [],
  )
  yield* put(slug, new Map(open))
})

/** Whether nothing of the file at `path` counts any more. What an undo did ends
 * with the undo's own record (`expireUndos`). */
export const beforeIsOver = Effect.fnUntraced(function* (
  path: string,
  now: number,
) {
  const file = yield* readFile(path)
  return (
    file !== null &&
    now >= file.until &&
    !Object.values(file.entries).some(({ taken }) => taken)
  )
})
