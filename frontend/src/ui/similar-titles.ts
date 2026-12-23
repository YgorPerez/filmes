import type { FilmPage } from '@filmes/engine'
import type { TitleCard } from '@filmes/finder/title-card'
import { queryOptions, useQuery } from '@tanstack/react-query'
import { readSimilarTitles } from '#/content/film-page'
import { homeSends } from './last-shelves'
import { usePageClient } from './my-taste-queries'

// The read of a title's Parecidos (#2978). The page asks for them once it is up, so its first screen never waits, and
// has the tab (`film-similar.tsx`) when they come: a title the engine finds nothing like has none.

/** The Parecidos of a title as `person` sees them, or a visitor. */
export const similarQuery = (id: string, person: string | undefined) =>
  queryOptions({
    queryKey: ['parecidos', id, person ?? null],
    queryFn: (): Promise<TitleCard[]> => readSimilarTitles({ data: id }),
  })

/** They, once read, and what marking one of them posts. */
export function useSimilarTitles({ id, viewer }: FilmPage) {
  const client = usePageClient()
  const query = similarQuery(id, viewer?.person)
  const { data } = useQuery(query, client)
  const { queryKey } = query
  return {
    titles: data ?? [],
    sends: viewer && {
      ...homeSends(client, viewer.person),
      // What she marks is on the cards already; the next page reads it.
      keep: () =>
        void client.invalidateQueries({ queryKey, refetchType: 'none' }),
    },
  }
}
