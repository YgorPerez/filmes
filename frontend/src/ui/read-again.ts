import type { AnyRouter, ParsedLocation } from '@tanstack/react-router'
import { reportFailure } from '@filmes/finder/failure-report'
import { isRefusal } from '#/content/required'

// Reads the page on screen again without risking what is on it (#4814). The
// router's `invalidate` puts a loader that fails in the place of the page, and
// a form with it, and resolves as if it had worked.

declare module '@tanstack/react-router' {
  interface HistoryState {
    /** The read is `readAgain`'s: what the page has does not answer it. */
    readAgain?: true
  }
}

/** `shouldReload` of a page that `readAgain` reads; any other read keeps the
 * router's own rule. */
export const onReadAgain = ({ location }: { location: ParsedLocation }) =>
  location.state.readAgain

/** Reads the page aside, as a preload, and shows it only once all of it came.
 * One that fails says why and leaves the page as it is. The page from before
 * is not kept for when she comes back. */
export async function readAgain(router: AnyRouter) {
  const { href, pathname } = router.latestLocation
  const stop = router.subscribe('onLoad', ({ hrefChanged }) => {
    if (!hrefChanged) return
    stop()
    router.clearCache({ filter: (match) => match.pathname === pathname })
  })
  const matches = await router.preloadRoute({
    to: '.',
    search: true,
    state: { readAgain: true },
  })
  // She left, or a newer save reads it instead.
  if (!matches || router.latestLocation.href !== href) return
  const failed = matches.find(({ status }) => status !== 'success')
  if (failed) {
    // A login that ended is no failure: the next page asks for it.
    if (!isRefusal(failed.error))
      reportFailure({ operation: 'page', error: failed.error })
    return
  }
  stop()
  await router.load({ sync: true })
}
