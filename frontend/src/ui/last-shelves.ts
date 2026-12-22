// The shelves she last saw on Início (#2877). Apart from the route: a value
// that its loader and its component share would keep the page in the entry
// chunk.

import type { QueryClient } from '@tanstack/react-query'
import { useEffect } from 'react'
import type { readHomeShelves } from '#/content/gallery'
import { ownerQuery } from '#/content/owner'

type HomeShelves = Awaited<ReturnType<typeof readHomeShelves>>

/** Where the shelves she last saw are kept: under the Dono's key, so that
 * whatever drops her (a mutation) drops them. */
const shelvesKey = (person: string) => [
  ...ownerQuery.queryKey,
  person,
  'shelves',
]

/** The shelves `person` last saw, or none yet. */
export const keptShelves = (client: QueryClient, person: string) =>
  client.getQueryData<HomeShelves>(shelvesKey(person))

/** Keeps `shelves` once they arrive, also after she left the page, and
 * gives the ones kept before. Only an effect writes: the server keeps none. */
export function useLastShelves(
  client: QueryClient,
  person: string,
  shelves: Promise<HomeShelves> | HomeShelves | undefined,
) {
  useEffect(() => {
    if (!shelves) return
    // An entry a mutation dropped meanwhile stays dropped: late shelves only
    // reach this one.
    const kept = client.getQueryCache().build<HomeShelves>(client, {
      queryKey: shelvesKey(person),
      gcTime: Infinity,
    })
    void Promise.resolve(shelves).then((came) => {
      if (!came.failed) kept.setData(came)
    })
  }, [client, person, shelves])
  return keptShelves(client, person)
}
