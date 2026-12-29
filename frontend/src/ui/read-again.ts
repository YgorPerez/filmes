import type {
  AnyRouteMatch,
  AnyRouter,
  ParsedLocation,
} from '@tanstack/react-router'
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

let saving: Promise<unknown> = Promise.resolve()

/** A save is on its way: a page read meanwhile waits for its answer. `save`
 * never rejects. */
export function saveStarted(save: Promise<void>) {
  saving = Promise.all([saving, save])
}

/** Before a page with a form reads: back here before the last save was
 * answered, she would find the form from before it. */
export const savesAnswered = () => saving

/** Drops the page on screen from the router's cache once she leaves it, however
 * long the way out takes: its form starts from what was read before the save.
 * Called before the save goes, while that page is still the one on screen.
 * Gives the way to stop, for when the page was read again. */
export function forgetOnLeaving(router: AnyRouter) {
  const page = router.state.matches.at(-1)?.id
  const stop = router.subscribe('onLoad', () => {
    if (router.state.matches.some(({ id }) => id === page)) return
    stop()
    router.clearCache({ filter: ({ id }) => id === page })
  })
  return stop
}

const personOf = (matches: readonly AnyRouteMatch[]) =>
  matches[0]?.context.owner?.person

/** Reads the page aside, as a preload, and shows it only once all of it came
 * and is still hers. One that fails says why and leaves the page as it is.
 * True when the page shows what was read. */
export async function readAgain(router: AnyRouter) {
  const { latestLocation: here } = router
  const page = router.matchRoutes(here).at(-1)?.id
  const matches = await router.preloadRoute({
    to: '.',
    search: true,
    state: { readAgain: true },
  })
  // She left, or a newer save reads it instead.
  if (!matches || router.latestLocation.href !== here.href) return false
  // Sent elsewhere: the login ended, which the next page asks for.
  if (matches.at(-1)?.id !== page) return false
  const failed = matches.find(({ status }) => status !== 'success')
  if (
    matches[0] !== failed &&
    personOf(matches) !== personOf(router.state.matches)
  ) {
    // Another tab opened another profile: nothing read is shown, and the
    // root's own check starts the page from nothing (#3677).
    router.clearCache()
  } else if (failed) {
    // What the profile or the login does not open is no failure.
    if (!isRefusal(failed.error))
      reportFailure({ operation: 'page', error: failed.error })
    return false
  }
  await router.load({ sync: true })
  return router.latestLocation.href === here.href
}
