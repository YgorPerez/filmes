import { useEffect, useState } from 'react'
import type { QueryClient } from '@tanstack/react-query'
import type { FilmViewProps } from './film-view'
import { onDemand } from './ds/on-demand'
import { filmViewQuery } from './my-taste-queries'

// The title's page inside its sheet (`film-sheet.tsx`), and what brings it ahead of the tap (`title-ahead.ts`).

/** What the sheet holds, with the player: it says the title's name without
 * waiting for this. */
export const titleView = onDemand<FilmViewProps>(
  async () => (await import('./film-view')).FilmView,
)

/** Whether the title page's files are in (`title-ahead.ts`); what kept them
 * out is the screen's to say. */
export function useTitleView() {
  const [here, setHere] = useState(titleView.isLoaded)
  useEffect(() => {
    if (here) return
    titleView.preload().then(
      () => setHere(true),
      (error: unknown) =>
        setHere(() => {
          throw error
        }),
    )
  }, [here])
  return here
}

/** Ahead of the tap that opens the sheet (`title-ahead.ts`): the title page's
 * files, and the title. */
export const readTitle = (client: QueryClient | undefined, id: string) =>
  Promise.all([titleView.preload(), client?.prefetchQuery(filmViewQuery(id))])
