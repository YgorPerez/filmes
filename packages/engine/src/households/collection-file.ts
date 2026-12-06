// The Coleção da Casa's file (#656): `household-collections/<slug>.json` in
// filmes-dados, a list of `{ film, format }` in the order the films came in.
// Apart from `collection.ts`, which edits it as a Dono, so that Só o que
// temos reads it without the Casa operations (and their import of the
// Programas, which import the Restrições).

import { Effect, Schema } from 'effect'
import { DataStore } from '../data/DataStore.ts'
import { engineError, type EngineError } from '../runtime/EngineError.ts'

/** How a Casa has a film: a disc (DVD, Blu-ray) or a file. */
export const COLLECTION_FORMATS = ['disc', 'file'] as const
export type CollectionFormat = (typeof COLLECTION_FORMATS)[number]

/** Where the Casa's Coleção lives. */
export const collectionFile = (slug: string): string =>
  `household-collections/${slug}.json`

const Stored = Schema.Array(
  Schema.Struct({
    film: Schema.String,
    format: Schema.Literals(COLLECTION_FORMATS),
  }),
)
export type StoredCollection = typeof Stored.Type

/** The Coleção as saved; none without a file. No check of who asks: the
 * caller has done it (Só o que temos reads the Casa the request named). */
export const readCollection = (
  slug: string,
): Effect.Effect<StoredCollection, EngineError, DataStore> =>
  Effect.gen(function* () {
    const text = yield* (yield* DataStore).read(collectionFile(slug))
    if (text === null) return []
    const invalid = (why: string) =>
      engineError('invalid_data', `${collectionFile(slug)}: ${why}`)
    const parsed = yield* Effect.try({
      try: () => JSON.parse(text) as unknown,
      catch: (error) => invalid(String(error)),
    })
    return yield* Schema.decodeUnknownEffect(Stored)(parsed).pipe(
      Effect.mapError((error) => invalid(error.message)),
    )
  })
