import { Context, Effect, Scope } from 'effect'
import { DataStore, type DataStoreShape } from '../data/DataStore.ts'
import {
  bareAddition,
  mergedAdditions,
  sortedAdditions,
  type AdditionToKeep,
} from '../data/catalog-additions.ts'
import { Sqlite, type Connection } from '../sqlite/Sqlite.ts'

/** Once a preview starts writing, its writer lasts until the operation ends.
 * A stale read must not restart a network lookup inside that scope. */
export const InImportPreview = Context.Reference<boolean>(
  '@filmes/engine/imports/InImportPreview',
  { defaultValue: () => false },
)

/** Run a file reader with its usual reload and counts. The uploaded bytes
 * and updated Pessoa exist only in this request. Roll the derived rows
 * back before releasing the writer, even on a successful preview. */
export function previewImport<A, E, R>(operation: Effect.Effect<A, E, R>) {
  return Effect.gen(function* () {
    const store = yield* DataStore
    const sqlite = yield* Sqlite
    const files = new Map<string, string | Uint8Array | null>()
    const additions: AdditionToKeep[] = []
    const keptAdditions = Effect.map(store.keptAdditions, (kept) =>
      sortedAdditions(mergedAdditions(kept, additions)),
    )
    // Parsing, mapping and the first TMDB requests happen before we need a writer.
    const scope = yield* Effect.scope
    let active: Connection | undefined
    const writer = yield* Effect.cached(
      Scope.provide(sqlite.preview, scope).pipe(
        Effect.tap((db) =>
          Effect.sync(() => {
            active = db
          }),
        ),
      ),
    )
    const local = Sqlite.of({
      ...sqlite,
      read: (use, options) =>
        Effect.suspend(() =>
          active && !options ? use(active) : sqlite.read(use, options),
        ),
      write: (use) => Effect.flatMap(writer, use),
      writeScoped: (_, use) => Effect.flatMap(writer, use),
    })
    const preview: DataStoreShape = {
      ...store,
      markdown: undefined,
      list: (prefix) =>
        Effect.map(store.list(prefix), (paths) => {
          const visible = new Set(paths)
          for (const [path, value] of files) {
            if (!path.startsWith(prefix + '/')) continue
            if (value === null) visible.delete(path)
            else visible.add(path)
          }
          return [...visible].sort()
        }),
      read: (path) => {
        const value = files.get(path)
        return value === undefined
          ? store.read(path)
          : Effect.succeed(
              value === null
                ? null
                : typeof value === 'string'
                  ? value
                  : new TextDecoder().decode(value),
            )
      },
      readBytes: (path) => {
        const value = files.get(path)
        return value === undefined
          ? store.readBytes(path)
          : Effect.succeed(
              value === null
                ? null
                : typeof value === 'string'
                  ? new TextEncoder().encode(value)
                  : value,
            )
      },
      write: (path, value) =>
        Effect.sync(() => {
          files.set(path, value)
        }),
      remove: (path) =>
        Effect.sync(() => {
          files.set(path, null)
        }),
      keptAdditions,
      catalogAdditions: Effect.map(keptAdditions, (kept) =>
        kept.map(bareAddition),
      ),
      addToCatalog: (titles) =>
        Effect.sync(() => {
          additions.push(...titles)
        }),
      keepEpisodes: () => Effect.die('Unexpected catalog change'),
      transactionFiles: (_, use) => local.write(use),
      transaction: (_, use) => local.write(use),
    }
    return yield* operation.pipe(
      Effect.provideService(InImportPreview, true),
      Effect.provideService(DataStore, preview),
      Effect.provideService(Sqlite, local),
    )
  }).pipe(Effect.scoped)
}
