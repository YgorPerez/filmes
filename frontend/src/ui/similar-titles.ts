import type { FilmPage } from '@filmes/engine'
import type { TitleCard } from '@filmes/finder/title-card'
import { queryOptions, useQuery } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { readSimilarTitles } from '#/content/film-page'
import { homeSends } from './last-shelves'
import { usePageClient } from './my-taste-queries'

// The read of a title's Parecidos (#2978). The page asks for them once the browser has nothing else to do, so its first
// screen never waits, and has the tab (`film-similar.tsx`) when they come: a title the engine finds nothing like has
// none. The first read of a title is work for the server, so one she leaves at once and a crawler never ask.

/** The Parecidos of a title as `person` sees them, or a visitor. */
export const similarQuery = (id: string, person: string | undefined) =>
  queryOptions({
    queryKey: ['parecidos', id, person ?? null],
    queryFn: (): Promise<TitleCard[]> => readSimilarTitles({ data: id }),
  })

/** A search engine that runs the page's code, by its user agent; the others
 * never get to the read. */
const CRAWLER = /bot[/-]|crawler|spider|slurp|Google-InspectionTool/i

/** Whether who opened the page may have use for the tab. */
export const wantsSimilar = (
  viewer: FilmPage['viewer'],
  userAgent: string,
): boolean => Boolean(viewer) || !CRAWLER.test(userAgent)

/** How long a page that never rests makes her wait for the tab. */
const LONGEST_WAIT_MS = 2000

/** Whether the browser has rested since the component came. */
function useRested() {
  const [rested, setRested] = useState(false)
  useEffect(() => {
    const rest = () => setRested(true)
    // Safari has no `requestIdleCallback`.
    if (!('requestIdleCallback' in window)) {
      const timer = setTimeout(rest, 200)
      return () => clearTimeout(timer)
    }
    const idle = requestIdleCallback(rest, { timeout: LONGEST_WAIT_MS })
    return () => cancelIdleCallback(idle)
  }, [])
  return rested
}

/** They, once read, and what marking one of them posts. */
export function useSimilarTitles({ id, viewer }: FilmPage) {
  const client = usePageClient()
  const query = similarQuery(id, viewer?.person)
  const rested = useRested()
  const { data } = useQuery(
    {
      ...query,
      enabled: rested && wantsSimilar(viewer, navigator.userAgent),
    },
    client,
  )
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
