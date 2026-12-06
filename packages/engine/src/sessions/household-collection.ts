// Só o que temos in a Session of a Casa (#656): the Casa's Coleção counts
// too. A Session opened from a Casa, or a refazer of one (`household:` in
// its file), fills the Restrição's `household` when the request asks for
// Só o que temos without one; `services: []`, which turns it off, stays
// off. A `household` the request names is checked like the Session's own:
// a Casa the Dono is not in does not exist (`unknown_household`).

import { Effect } from 'effect'
import { isMapping } from '../data/yaml.ts'
import { requestedHousehold } from '../households/households.ts'
import { readSession } from './file.ts'
import type { RecommendSessionRequest } from './open.ts'

/** The slug of the Casa the Session started from, if any. */
const sessionHouseholdSlug = (session: string) =>
  Effect.map(readSession(session), ({ frontmatter }) => {
    const household = isMapping(frontmatter)
      ? frontmatter.get('household')
      : undefined
    return typeof household === 'string' && household !== ''
      ? household
      : undefined
  })

/** The request with the Casa whose Coleção Só o que temos reads. */
export const withHouseholdCollection = (
  request: RecommendSessionRequest,
  household: string | undefined,
) =>
  Effect.gen(function* () {
    const asked = request.onlyOurs
    if (asked === undefined) return request
    if (asked.household !== undefined) {
      const named = yield* requestedHousehold(asked.household)
      return { ...request, onlyOurs: { ...asked, household: named.slug } }
    }
    if (asked.services?.length === 0) return request
    const slug =
      household ??
      (request.session
        ? yield* sessionHouseholdSlug(request.session)
        : undefined)
    return slug === undefined
      ? request
      : { ...request, onlyOurs: { ...asked, household: slug } }
  })
