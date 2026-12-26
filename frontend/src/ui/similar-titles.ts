import type { FilmPage } from '@filmes/engine'
import type { TitleCard } from '@filmes/finder/title-card'
import type { SimilarThemeRow } from '@filmes/finder/title-page'
import { queryOptions, useQuery } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { readSimilarThemes, readSimilarTitles } from '#/content/film-page'
import { homeSends } from './last-shelves'
import { usePageClient } from './page-client'

// The read of a title's Parecidos (#2978). The page asks for them once the browser has nothing else to do, so its first
// screen never waits, and has the tab (`film-similar.tsx`) when they come: a title the engine finds nothing like has
// none. The first read of a title is work for the server, so one she leaves at once and a crawler never ask.

/** The Parecidos of a title as `person` sees them, or a visitor. */
export const similarQuery = (id: string, person: string | undefined) =>
  queryOptions({
    queryKey: ['parecidos', id, person ?? null],
    queryFn: (): Promise<TitleCard[]> => readSimilarTitles({ data: id }),
  })

/** The same ones in rows by theme (#3842). Under the key of the titles, so
 * what makes them old makes these old too. */
export const similarThemesQuery = (id: string, person: string | undefined) =>
  queryOptions({
    queryKey: [...similarQuery(id, person).queryKey, 'temas'],
    queryFn: (): Promise<SimilarThemeRow[]> => readSimilarThemes({ data: id }),
  })

/** A search engine that runs the page's code, by its user agent; the others
 * never get to the read. */
const CRAWLER = /bot[/-]|crawler|spider|slurp|Google-InspectionTool/i

/** Whether who opened the page may have use for the tab. */
export const wantsSimilar = (loggedIn: boolean, userAgent: string): boolean =>
  loggedIn || !CRAWLER.test(userAgent)

/** How long a page that never rests makes her wait for the tab. */
const LONGEST_WAIT_MS = 2000

/** Whether to ask now: once the browser rests, and never for a crawler. */
function useAsks(loggedIn: boolean) {
  const [asks, setAsks] = useState(false)
  useEffect(() => {
    if (!wantsSimilar(loggedIn, navigator.userAgent)) return
    const rest = () => setAsks(true)
    // Safari has no `requestIdleCallback`.
    if (!('requestIdleCallback' in window)) {
      const timer = setTimeout(rest, 200)
      return () => clearTimeout(timer)
    }
    const idle = requestIdleCallback(rest, { timeout: LONGEST_WAIT_MS })
    return () => cancelIdleCallback(idle)
  }, [loggedIn])
  return asks
}

/** They, once read, and what marking one of them posts. */
export function useSimilarTitles({ id, viewer }: FilmPage) {
  const client = usePageClient()
  const query = similarQuery(id, viewer?.person)
  const enabled = useAsks(Boolean(viewer))
  const { data } = useQuery({ ...query, enabled }, client)
  const { data: themes } = useQuery(
    { ...similarThemesQuery(id, viewer?.person), enabled: !!data?.length },
    client,
  )
  const { queryKey } = query
  return {
    titles: data ?? [],
    themes: themes ?? [],
    sends: viewer && {
      ...homeSends(client, viewer.person),
      // What she marks is on the cards already; the next page reads it.
      keep: () => {
        // The list past the first ones is one of the Galeria's (#3841).
        for (const read of [queryKey, ['galeria']])
          void client.invalidateQueries({
            queryKey: read,
            refetchType: 'none',
          })
      },
    },
  }
}
