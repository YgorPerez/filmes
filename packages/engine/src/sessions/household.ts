// A new Session started from a Casa (#489): the Casa's members are the
// Presentes when the request names none, and each of its defaults (the
// Programa fields of `presets.toml`) fills the field the request leaves
// out, so what the Dono asked wins. `householdFilled` is the app's form,
// already filled by the Casa's chip: the Casa is only recorded.

import { Effect } from 'effect'
import { readCollection } from '../households/collection-file.ts'
import { requestedHousehold } from '../households/households.ts'
import type { Household } from '../households/Household.ts'
import { PRESET_FIELDS } from '../recommendation/presets.ts'
import { engineError } from '../runtime/EngineError.ts'
import type { RecommendSessionRequest } from './open.ts'

/** The request with the Casa's members and defaults where it has none. */
const fromHousehold = (
  request: RecommendSessionRequest,
  household: Household,
): RecommendSessionRequest => {
  const defaults = Object.fromEntries(
    PRESET_FIELDS.flatMap((field) =>
      request[field] === undefined && household.defaults[field] !== undefined
        ? [[field, household.defaults[field]]]
        : [],
    ),
  )
  return {
    ...request,
    ...defaults,
    attendees:
      request.attendees.length > 0 ? request.attendees : household.members,
  }
}

/** Só o que temos asked with no services of its own ("só o que temos", or
 * the Casa's default, #500) takes the Casa's, also on a form the Casa
 * already filled. A Casa with no Serviços asks for nothing, unless it has
 * a Coleção (#656): then Só o que temos is the Coleção. */
const withServices = (
  request: RecommendSessionRequest,
  household: Household,
  collection: boolean,
): RecommendSessionRequest =>
  request.onlyOurs !== undefined && request.onlyOurs.services === undefined
    ? {
        ...request,
        onlyOurs: {
          services: household.services,
          ...(collection && { household: household.slug }),
        },
      }
    : request

/** Whether the Casa's Coleção counts for a request with no services and a
 * Casa with none: only one with films in it. */
const collectionCounts = (
  request: RecommendSessionRequest,
  household: Household,
) =>
  request.onlyOurs?.services === undefined && household.services.length === 0
    ? Effect.map(readCollection(household.slug), (films) => films.length > 0)
    : Effect.succeed(false)

/** The request as the Casa it names fills it, and the Casa. */
export const withHousehold = (request: RecommendSessionRequest) =>
  Effect.gen(function* () {
    if (request.household === undefined)
      return { request, household: undefined }
    if (request.session)
      return yield* engineError(
        'invalid_usage',
        'a Casa vale só ao abrir uma Sessão',
      )
    const household = yield* requestedHousehold(request.household)
    const filled = request.householdFilled
      ? request
      : fromHousehold(request, household)
    return {
      request: withServices(
        filled,
        household,
        yield* collectionCounts(filled, household),
      ),
      household,
    }
  })
