// What the engine computes from the Catálogo alone, kept for as long as the
// database file is the same (#888, map #887): `Connection.memo`. The Tags
// populares, the tag vocabulary and the Parecença ranking of the Grade de
// sementes read millions of rows of the Tag Genome and the MovieLens tags,
// and nothing a Pessoa writes changes them: the Catálogo's tables change
// only with a new file, which `db:publish` swaps in under a new inode. So
// each value is kept by its name and the file's identity (path, device and
// inode), and a new file computes it again. Only a value that reads nothing
// but the Catálogo and the config goes here; the config does not change
// while the process runs.
//
// One memo per `Sqlite` service, so per engine. It keeps at most
// `MEMO_ENTRIES` values, the least recently used leaving first. A file that
// is not there keeps nothing.

import { statSync } from 'node:fs'
import { Effect } from 'effect'

/** How many values the memo keeps. */
const MEMO_ENTRIES = 256

/** Keeps `compute`'s value under `name` for the file the connection reads. */
export type Memo = <A, E, R>(
  name: string,
  compute: Effect.Effect<A, E, R>,
) => Effect.Effect<A, E, R>

/** The database file's identity: a file swapped in has another inode. */
const identityOf = (path: string): string | undefined => {
  try {
    const stat = statSync(path)
    return `${path}\0${stat.dev}\0${stat.ino}`
  } catch {
    return undefined
  }
}

/** A memo shared by every connection of one `Sqlite`; `memoFor(path)` is
 * the memo of a connection to `path`. */
export function catalogMemo(): (path: string | undefined) => Memo {
  const kept = new Map<string, unknown>()
  const keep = (key: string, value: unknown) => {
    kept.delete(key)
    kept.set(key, value)
    for (const old of kept.keys()) {
      if (kept.size <= MEMO_ENTRIES) break
      kept.delete(old)
    }
  }
  return (path) =>
    <A, E, R>(name: string, compute: Effect.Effect<A, E, R>) =>
      Effect.suspend(() => {
        const file = path === undefined ? undefined : identityOf(path)
        if (file === undefined) return compute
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

/** The memo of a connection to a file of one's own (a rebuild's): nothing
 * is kept. */
export const noMemo: Memo = (_name, compute) => compute
