// What the Chegou (#657) last saw of each film it checks for a Casa:
// `household-offers/<slug>.json` in filmes-dados, by film, the day of the
// check and the TMDB ids of the services that offered it in Brazil by
// subscription, free or with ads (empty when none did, or TMDB did not know
// the film). Only the films on the members' lists that day are kept;
// deleting the Casa deletes it.

import { Effect, Schema } from 'effect'
import { DataStore } from '../data/DataStore.ts'
import { engineError, type EngineError } from '../runtime/EngineError.ts'

export const householdOffersFile = (slug: string): string =>
  `household-offers/${slug}.json`

const Seen = Schema.Struct({
  /** `YYYY-MM-DD`. */
  checked: Schema.String,
  services: Schema.Array(Schema.Int),
})

const Stored = Schema.Record(Schema.String, Seen)
export type StoredOffers = typeof Stored.Type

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
    return yield* Schema.decodeUnknownEffect(Stored)(parsed).pipe(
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
