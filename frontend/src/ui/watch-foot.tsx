import { WATCH } from '@filmes/finder/watch-offers'
import { AppLink } from './ds/button'

/** The foot of Onde assistir (#482): the way out to TMDB's watch page, when
 * there is an offer, and where the data came from and when. */
export function WatchFoot({
  link,
  checkedOn,
}: {
  link: string | null
  checkedOn: string
}) {
  return (
    <p className="flex flex-wrap items-center gap-x-3 text-caption text-fg-2">
      {link !== null && (
        <AppLink
          href={link}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex min-h-11 items-center text-control-s text-brand-ink underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink"
        >
          {WATCH.more}
          <span className="sr-only"> {WATCH.newTab}</span>
        </AppLink>
      )}
      <span>{WATCH.attribution}</span>
      <span>{WATCH.checked(checkedOn)}</span>
    </p>
  )
}
