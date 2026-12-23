// The shelves she last saw on Início (#2877). Apart from the route: a value
// that its loader and its component share would keep the page in the entry
// chunk.

import type { QueryClient } from '@tanstack/react-query'
import { useEffect } from 'react'
import type { readHomeShelves } from '#/content/gallery'
import { ownerQuery } from '#/content/owner'
import type { ListTitle } from './ds/finder-hero'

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

/** Minha lista from Início's hero (#2943), as Explorar's menu saves it. The
 * shelves kept for her return say it too. Its words and its queue come with
 * the first tap, never with the page. */
export const listFromHome =
  (client: QueryClient, person: string): ListTitle =>
  async (film, on) => {
    const { GALLERY, postWatchlist } = await import('./gallery-query')
    const form = new FormData()
    form.set('filme', film.id)
    form.set('lista', on ? 'sim' : 'nao')
    form.set('_version', JSON.stringify(film.watchlist ?? null))
    form.set('_title', film.title)
    if (!on && film.watchlist !== 'filmes')
      return {
        notice: `${GALLERY.onImported(film.watchlist!)}. ${GALLERY.removeAt(film.watchlist!)}`,
      }
    const answer = await postWatchlist(person)(form)
    if (!answer) return { notice: GALLERY.listRefusals.indisponivel }
    if ('error' in answer) return { notice: GALLERY.listRefusals[answer.error] }
    client.setQueryData<HomeShelves>(shelvesKey(person), (kept) =>
      kept ? withList(kept, film.id, answer.watchlist) : kept,
    )
    return answer
  }

/** `kept` with every card of `film` on `list`. */
const withList = (
  kept: HomeShelves,
  film: string,
  list: string | null,
): HomeShelves => ({
  ...kept,
  shelves: kept.shelves.map((shelf) => ({
    ...shelf,
    films: shelf.films.map((card) =>
      card.id === film ? { ...card, watchlist: list ?? undefined } : card,
    ),
  })),
})
