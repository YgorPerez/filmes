import { Context, Effect, Layer } from 'effect'
import { DataStore } from '../data/DataStore.ts'

// Who hears that something a connected service may want to know was written (#4232): the app, which runs the sync of those
// Pessoas a little later (`imports/service-transfer.ts`). No write waits for it.

/** Why: her own documents were `written`, or a `session` read hers before
 * it opened, which sends nothing. */
export type WakeReason = 'written' | 'session'

export const ServiceWake = Context.Reference<
  ((people: readonly string[], why: WakeReason) => void) | null
>('@filmes/engine/runtime/ServiceWake', { defaultValue: () => null })

const Written = Context.Reference<Set<string> | null>(
  '@filmes/engine/runtime/ServiceWake/Written',
  { defaultValue: () => null },
)

/** The documents the sync compares: her Já vistos, Notas and watchlist, her
 * Episódios and her Pausados. */
const HERS = /^(?:people|episodes|show-states)\/([^/]+)\.(?:md|json)$/

/** The store underneath, telling `ServiceWake` whose documents each
 * transaction wrote, once it is kept. */
export const tellWrites: Layer.Layer<DataStore, never, DataStore> =
  Layer.effect(
    DataStore,
    Effect.map(DataStore, (store) => {
      const note = (path: string) =>
        Effect.map(Written, (written) => {
          const slug = HERS.exec(path)?.[1]
          if (slug !== undefined) written?.add(slug)
        })
      const telling = <A, E, R>(transaction: Effect.Effect<A, E, R>) =>
        Effect.gen(function* () {
          const written = new Set<string>()
          const done = yield* Effect.provideService(
            transaction,
            Written,
            written,
          )
          if (written.size > 0) (yield* ServiceWake)?.([...written], 'written')
          return done
        })
      return DataStore.of({
        ...store,
        write: (path, content) =>
          Effect.andThen(store.write(path, content), note(path)),
        remove: (path) => Effect.andThen(store.remove(path), note(path)),
        transaction: (options, use) => telling(store.transaction(options, use)),
        transactionFiles: (options, use) =>
          telling(store.transactionFiles(options, use)),
      })
    }),
  )
