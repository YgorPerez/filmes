// A new Session started from a Casa (#489): the Casa's members are the
// Presentes when the request names none, and each of its defaults (the
// Programa fields of `presets.toml`) fills the field the request leaves
// out, so what the Dono asked wins. `householdFilled` is the app's form,
// already filled by the Casa's chip: the Casa is only recorded.

import { Effect } from 'effect'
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
 * already filled. */
const withServices = (
  request: RecommendSessionRequest,
  household: Household,
): RecommendSessionRequest =>
  request.onlyOurs !== undefined && request.onlyOurs.services === undefined
    ? { ...request, onlyOurs: { services: household.services } }
    : request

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
    return {
      request: withServices(
        request.householdFilled ? request : fromHousehold(request, household),
        household,
      ),
      household,
    }
  })
