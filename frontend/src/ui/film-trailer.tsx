import type { TrailerDevice } from '@filmes/finder/home'
import type { FilmPage } from '@filmes/engine'
import { lazy, Suspense, useEffect, useState } from 'react'
import { useTrailerStart, WIDE } from './ds/trailer-start'

const HeroTrailer = lazy(async () => ({
  default: (await import('./ds/hero-trailer')).HeroTrailer,
}))

/** The title's trailer over its still, muted, after a still moment (#2948,
 * map #2937, D6): on a wide page only, and gone for good once anything on the
 * page plays. */
export function FilmTrailer({
  page: { id, title, year, trailer },
  device,
}: {
  page: FilmPage
  /** For a story: the device as given, never the browser's. */
  device?: TrailerDevice
}) {
  const start = useTrailerStart(trailer, device, WIDE)
  const [over, end] = useState(false)
  useEffect(() => {
    if (start !== 'itself' || over) return
    // `play` does not bubble, and the trailer's own stays in its frame.
    const stop = () => end(true)
    document.addEventListener('play', stop, true)
    return () => document.removeEventListener('play', stop, true)
  }, [start, over])
  if (start !== 'itself' || over) return null
  return (
    <Suspense>
      <HeroTrailer
        film={{ id, title, year, trailer }}
        asked={false}
        stoppable
        failed={() => end(true)}
      >
        <div className="film-shade absolute inset-0" />
      </HeroTrailer>
    </Suspense>
  )
}
