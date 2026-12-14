import { Effect, Schema } from 'effect'
import { DataStore } from '../data/DataStore.ts'
import { engineError, type EngineError } from '../runtime/EngineError.ts'

// The Coleção da Casa's file (#656): `household-collections/<slug>.json` in filmes-dados, a list of `{ film, format
// }` in the order the films came in. Apart from `collection.ts`, which edits it as a Dono, so that Só o que temos
// reads it without the Casa operations (and their import of the Programas, which import the Restrições).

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

// What the Chegou (#657) last saw of each film it checks for a Casa: `household-offers/<slug>.json` in
// filmes-dados, by film, the day of the check and the TMDB ids of the services that offered it in Brazil by
// subscription, free or with ads (empty when none did, or TMDB did not know the film). Only the films on the
// members' lists that day are kept; deleting the Casa deletes it.

export const householdOffersFile = (slug: string): string =>
  `household-offers/${slug}.json`

const Seen = Schema.Struct({
  /** `YYYY-MM-DD`. */
  checked: Schema.String,
  services: Schema.Array(Schema.Int),
})

const OffersFileStored = Schema.Record(Schema.String, Seen)
export type StoredOffers = typeof OffersFileStored.Type

/** The last check of each film; none without a file. */
export const readHouseholdOffers = (
  slug: string,
): Effect.Effect<StoredOffers, EngineError, DataStore> =>
  Effect.gen(function* () {
    const path = householdOffersFile(slug)
    const text = yield* (yield* DataStore).read(path)
    if (text === null) return {}
    const invalid = (why: string) =>
      engineError('invalid_data', `${path}: ${why}`)
    const parsed = yield* Effect.try({
      try: () => JSON.parse(text) as unknown,
      catch: (error) => invalid(String(error)),
    })
    return yield* Schema.decodeUnknownEffect(OffersFileStored)(parsed).pipe(
      Effect.mapError((error) => invalid(error.message)),
    )
  })

/** Writes the checks, by film id; none removes the file. */
export const writeHouseholdOffers = (
  slug: string,
  offers: StoredOffers,
): Effect.Effect<void, EngineError, DataStore> =>
  Effect.gen(function* () {
    const store = yield* DataStore
    const path = householdOffersFile(slug)
    const films = Object.keys(offers).toSorted()
    if (films.length === 0) return yield* store.remove(path)
    const sorted = Object.fromEntries(films.map((film) => [film, offers[film]]))
    yield* store.write(path, `${JSON.stringify(sorted, null, 2)}\n`)
  })
