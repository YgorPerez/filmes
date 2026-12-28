import type { ReactNode } from 'react'
import { FilmHeaderSkeleton } from './ds/film-header'
import { SkeletonText } from './ds/skeleton'
import { FILM_PAGE } from './film-declared'

// A title's page while it loads (#990). Apart from `film-view.tsx`, so the sheet shows it before the page's own files,
// with the player's, are there (#4698).

/** The page's column; the art alone runs past it, as wide as the window. */
export const PAGE = 'mx-auto w-full max-w-page px-gutter min-[900px]:max-w-wide'

/** Its first screen and a section, in their sizes, so nothing jumps when the
 * film lands. */
export function FilmViewSkeleton({
  top,
  paged = false,
  name,
}: {
  /** The page's top row. */
  top?: ReactNode
  paged?: boolean
  /** The title's, when what opened it already says it. */
  name?: string
}) {
  const column = paged ? PAGE : undefined
  return (
    <div aria-busy="true" className="flex flex-col gap-section font-ui">
      <p className="sr-only" role="status">
        {FILM_PAGE.loading}
      </p>
      <FilmHeaderSkeleton column={column} top={top} name={name} />
      <div aria-hidden="true" className={column}>
        <SkeletonText width="40%" className="text-title-m" />
        <SkeletonText width="100%" className="mt-3 text-body-m" />
        <SkeletonText width="85%" className="text-body-m" />
      </div>
    </div>
  )
}
