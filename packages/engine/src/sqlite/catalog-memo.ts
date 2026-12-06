// What the engine computes from the Catálogo alone, kept for as long as the
// database file is the same (#888, map #887): `Connection.memo`. The Tags
// populares, the tag vocabulary and the Parecença ranking of the Grade de
// sementes read millions of rows of the Tag Genome and the MovieLens tags,
// and nothing a Pessoa writes changes them: the Catálogo's tables change
// only with a new file, which `db:publish` (or a rebuild's `replace`)
// swaps in under a new identity. So each value is kept by its name and the
// identity of the file the pooled connection opened (path, device, inode,
// birth), and a new file computes it again. Unlike the cache of results
// (`ResultCache`, #890), a write does not drop it. Only a value that reads
// nothing but the Catálogo and the config goes here; the config does not
// change while the process runs.
//
// One memo per `Sqlite` service, so per engine. It keeps at most
// `MEMO_ENTRIES` values, the least recently used leaving first. A
// connection opened for one use (an authorizer, TEMP tables, a rebuild's
// own file) keeps nothing.

import { Effect } from 'effect'

/** How many values the memo keeps. */
const MEMO_ENTRIES = 256

/** Keeps `compute`'s value under `name` for the file the connection reads. */
export type Memo = <A, E, R>(
  name: string,
  compute: Effect.Effect<A, E, R>,
) => Effect.Effect<A, E, R>

/** A memo shared by the pooled connections of one `Sqlite`; `memoFor(file)`
 * is the memo of a connection to the file of that identity. */
export function catalogMemo(): (file: string) => Memo {
  const kept = new Map<string, unknown>()
  const keep = (key: string, value: unknown) => {
    kept.delete(key)
    kept.set(key, value)
    for (const old of kept.keys()) {
      if (kept.size <= MEMO_ENTRIES) break
      kept.delete(old)
    }
  }
  return (file) =>
    <A, E, R>(name: string, compute: Effect.Effect<A, E, R>) =>
      Effect.suspend(() => {
        const key = `${file}\0${name}`
        if (kept.has(key)) {
          const value = kept.get(key) as A
          keep(key, value)
          return Effect.succeed(value)
        }
        return Effect.tap(compute, (value) =>
          Effect.sync(() => keep(key, value)),
        )
      })
}

/** The memo of a connection opened for one use: nothing is kept. */
export const noMemo: Memo = (_name, compute) => compute
