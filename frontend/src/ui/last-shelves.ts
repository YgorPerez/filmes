// The shelves she last saw on Início (#2877). Apart from the route: a value
// that its loader and its component share would keep the page in the entry
// chunk.

import type { QueryClient } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { homeTimeZone } from '@filmes/finder/home-sessions'
import { PAGE_LIMIT_MS } from '@filmes/finder/page-read'
import type { readHomeShelves } from '#/content/home-shelves'
import { ownerQuery } from '#/content/owner'
import type { CardFacts, CardSends } from './card-marks'
import { listOpening } from './page-openings'

type HomeShelves = Awaited<ReturnType<typeof readHomeShelves>>

/** Where the shelves she last saw are kept, and under it what their rows
 * brought (`shelf-row-query.ts`): under the Dono's key, so that whatever
 * drops her (a mutation) drops them. */
export const shelvesKey = (person: string) => [
  ...ownerQuery.queryKey,
  person,
  'shelves',
  homeTimeZone(),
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
    // The ones she saw last are on the page meanwhile.
    if (shelves instanceof Promise && !keptShelves(client, person))
      listOpening(shelves)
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

const LATE: HomeShelves = { failed: true, shelves: [] }

/** `shelves`, or that they did not come once they pass a page's time (#3169):
 * the rest of Início stays, and they still take their place if they arrive.
 * A read of the browser ends by itself; the ones the server streams into the
 * page do not. */
export function useTimelyShelves(
  shelves: Promise<HomeShelves> | HomeShelves | undefined,
) {
  const [over, setOver] = useState<unknown>()
  useEffect(() => {
    if (!(shelves instanceof Promise)) return
    const timer = setTimeout(() => setOver(shelves), PAGE_LIMIT_MS)
    const arrived = () => {
      clearTimeout(timer)
      setOver(undefined)
    }
    shelves.then(arrived, () => clearTimeout(timer))
    return () => clearTimeout(timer)
  }, [shelves])
  return over !== undefined && over === shelves ? LATE : shelves
}

/** What Início's cards and its hero post (#2943, #2968), as Explorar's do,
 * and the shelves kept for her return say it too. The queue comes with the
 * first mark, never with the page. */
export function homeSends(client: QueryClient, person: string): CardSends {
  const sends = async () => (await import('./gallery-query')).cardSends(person)
  return {
    seen: async (film, said) => (await sends()).seen(film, said),
    undo: async (film, tokens) => (await sends()).undo(film, tokens),
    unsee: async (film) => (await sends()).unsee(film),
    restore: async (film) => (await sends()).restore(film),
    list: async (film, on) => (await sends()).list(film, on),
    newList: async (film, title) => (await sends()).newList?.(film, title),
    keep: (film, facts) => {
      const marked = <L extends Listed>(list: L) => withFacts(list, film, facts)
      client.setQueriesData<HomeShelves | Listed>(
        { queryKey: shelvesKey(person) },
        (kept) =>
          kept &&
          ('shelves' in kept
            ? { ...kept, shelves: kept.shelves.map(marked) }
            : marked(kept)),
      )
    },
  }
}

/** A shelf, or what its row brought. */
type Listed = Pick<HomeShelves['shelves'][number], 'films'>

/** `list` with `facts` on the card of `film`. */
const withFacts = <L extends Listed>(
  list: L,
  film: string,
  { seen, watchlist }: CardFacts,
): L => ({
  ...list,
  films: list.films.map((card) =>
    card.id === film
      ? {
          ...card,
          ...(seen !== undefined && { seen: seen ?? undefined }),
          ...(watchlist !== undefined && { watchlist: watchlist ?? undefined }),
        }
      : card,
  ),
})
