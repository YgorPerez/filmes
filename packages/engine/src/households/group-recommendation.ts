import { Effect } from 'effect'
import { usesDiscovery } from '../catalog/anime-discovery.ts'
import { resolvePerson } from '../people/people.ts'
import {
  recommend,
  type RecommendRequest,
} from '../recommendation/recommend.ts'
import { sharedRead } from '../runtime/Run.ts'
import { digestWithoutPlayback, INCOMPLETE_MS } from './home-titles.ts'

/** A group's request; a built Restrição has no key to be kept by. */
export type GroupRecommendationRequest = Omit<RecommendRequest, 'constraints'>

/** The Recomendação a group's Explorar lists, kept while nothing it reads
 * changes (Falha 134). The TV asks for it each time she opens Explorar, and
 * again when she comes back, and each took the VPS some 4 s of its one thread:
 * one she left went on beside the next one. Now those wait for the first and
 * take it. Where someone stopped playing leaves it alone, as in the homes. */
export const groupRecommendation = Effect.fnUntraced(function* (
  request: GroupRecommendationRequest,
) {
  const { include, exclude } = request.filters ?? {}
  // What these filters read has no version, as in the Galeria.
  if (usesDiscovery(include) || usesDiscovery(exclude))
    return yield* recommend(request)
  const people = yield* Effect.forEach(request.attendees, resolvePerson)
  return yield* sharedRead(
    'groupRecommendation',
    [request, people.map(digestWithoutPlayback)],
    recommend(request),
    {
      scope: {
        catalog: true,
        sessions: true,
        outsideDocument: people.map(({ slug }) => slug),
      },
      clone: false,
      incompleteFor: INCOMPLETE_MS,
    },
  )
})
