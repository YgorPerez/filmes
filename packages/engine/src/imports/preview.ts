import { Effect } from 'effect'
import { DataStore, type DataStoreShape } from '../data/DataStore.ts'
import { Sqlite } from '../sqlite/Sqlite.ts'

/** Run a file reader with its usual reload and counts. The uploaded bytes
 * and updated Pessoa exist only in this request. Roll the derived rows
 * back before releasing the writer, even on a successful preview. */
export function previewImport<A, E, R>(operation: Effect.Effect<A, E, R>) {
  return Effect.gen(function* () {
    const store = yield* DataStore
    const sqlite = yield* Sqlite
    const files = new Map<string, string | Uint8Array | null>()
    const preview: DataStoreShape = {
      ...store,
      markdown: undefined,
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
      // What the import would add is rolled back with its rows.
      addToCatalog: () => Effect.void,
      keepEpisodes: () => Effect.die('Unexpected catalog change'),
      transactionFiles: () => Effect.die('Unexpected document transaction'),
      transaction: (_, use) =>
        sqlite.write((db) =>
          Effect.gen(function* () {
            yield* db.exec('SAVEPOINT import_preview')
            const result = yield* use(db)
            yield* db.exec('ROLLBACK TO import_preview; RELEASE import_preview')
            return result
          }),
        ),
    }
    return yield* Effect.provideService(operation, DataStore, preview)
  })
}
