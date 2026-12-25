import type { Query, QueryClient } from '@tanstack/react-query'
import type { AnyRouter } from '@tanstack/react-router'
import { reportFailure } from '@filmes/finder/failure-report'
import { watchOpenings, type OpeningPlace } from '@filmes/finder/openings'

// Which screens of the site are slow to open (#3167): a page the browser loads or the router opens, a list's first page
// and its next ones, and the data a page draws after it. In the entry, so it only counts; what it finds leaves as any
// failure of the page (`page-failures.ts`).

const openings = watchOpenings({
  now: () => performance.now(),
  counts: () => !document.hidden && navigator.onLine,
  tell: (failure) => reportFailure(failure),
})

let here: OpeningPlace = () => ({})

let hidden = false
/** Whether this document was ever out of sight since its scripts began. */
export const wasHidden = () => hidden

/** The browser's own load of this page, until `pageReady`. */
const DOCUMENT = 'document'

/** How long the browser waited for this page's document and to paint it, with
 * the page seen; 0 in a browser that does not say when it was hidden (only
 * Chromium's do), since a page opened behind another would look slow. */
function documentTime() {
  const [load] = performance.getEntriesByType(
    'navigation',
  ) as PerformanceNavigationTiming[]
  const states = performance.getEntriesByType('visibility-state')
  if (!load || states.length === 0) return 0
  const now = performance.now()
  const [paint] = performance.getEntriesByName('first-contentful-paint')
  const ready = Math.max(load.responseEnd || now, paint?.startTime ?? now)
  // A page drawn ahead of the tap began to be waited for with it.
  const { activationStart = 0 } = load as { activationStart?: number }
  let seen = 0
  states.forEach(({ name, startTime }, i) => {
    const until = Math.min(states[i + 1]?.startTime ?? ready, ready)
    const from = Math.max(startTime, activationStart)
    if (name === 'visible' && until > from) seen += until - from
  })
  return seen
}

/** The film or the show of a page is what it is about. */
const filmOf = (pathname: string) =>
  /\/(tt\d{7,10})(?:\/|$)/.exec(pathname)?.[1]

/** Whether someone looks at a list that still waits for its first page or for
 * the next. A query that is no list says so with `meta.screen`. */
function waits(query: Query) {
  const { fetchStatus, status, fetchMeta } = query.state
  return (
    fetchStatus !== 'idle' &&
    query.getObserversCount() > 0 &&
    ('initialPageParam' in query.options || query.meta?.['screen'] === true) &&
    (status === 'pending' || fetchMeta?.fetchMore !== undefined)
  )
}

/** Counts how long what `router` opens takes; returns how to stop. */
export function watchOpeningsOf(router: AnyRouter, client: QueryClient) {
  const placeOf = (pathname: string) => {
    const [routes] = router.getMatchedRoutes(pathname)
    const place = { route: routes.at(-1)?.id, film: filmOf(pathname) }
    return () => place
  }
  here = placeOf(router.latestLocation.pathname)
  openings.page(DOCUMENT, here, documentTime())
  const stops = [
    // Without a change of address the page is only read again, as after a
    // change she saved; the first load is the document's.
    router.subscribe('onBeforeNavigate', (going) => {
      const { hrefChanged, fromLocation, toLocation } = going
      if (!hrefChanged || !fromLocation) return
      here = placeOf(toLocation.pathname)
      openings.page(router, here)
    }),
    router.subscribe('onResolved', () => openings.done(router)),
    client.getQueryCache().subscribe(({ query }) => {
      if (waits(query)) openings.list(query, here)
      else openings.done(query)
    }),
  ]
  const { leave } = openings
  function moved() {
    hidden ||= document.hidden
    openings.moved()
  }
  moved()
  document.addEventListener('visibilitychange', moved)
  addEventListener('online', moved)
  addEventListener('offline', moved)
  addEventListener('pagehide', leave)
  return () => {
    leave()
    for (const stop of stops) stop()
    document.removeEventListener('visibilitychange', moved)
    removeEventListener('online', moved)
    removeEventListener('offline', moved)
    removeEventListener('pagehide', leave)
  }
}

/** The page the browser loaded can be used. */
export const pageReady = () => openings.done(DOCUMENT)

/** What the page draws once `read` comes, which no query holds. */
export function listOpening(read: Promise<unknown>) {
  openings.list(read, here)
  const done = () => openings.done(read)
  void read.then(done, done)
}
