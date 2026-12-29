import type { AnyRouter, ParsedLocation } from '@tanstack/react-router'
import { reportFailure } from '@filmes/finder/failure-report'
import { isRefusal } from '#/content/required'
import type { SavedPage } from './preference-saves'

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

/** Drops `page` from the router's cache once she leaves it, however long the
 * way out takes: its form starts from what was read before the save. */
export function forgetOnLeaving(router: AnyRouter, page: SavedPage) {
  const stop = router.subscribe('onLoad', () => {
    if (router.state.matches.some(({ id }) => id === page.match)) return
    stop()
    router.clearCache({ filter: ({ id }) => id === page.match })
  })
}

/** Whether `page` is where she is or is going. */
const isNext = (router: AnyRouter, page: SavedPage) =>
  router.matchRoutes(router.latestLocation).at(-1)?.id === page.match

/** Whether `page` is open and she is not on her way out of it. */
function isOpen(router: AnyRouter, page: SavedPage) {
  const shown = router.state.matches.at(-1)
  return (
    shown?.id === page.match &&
    shown.status === 'success' &&
    isNext(router, page)
  )
}

/** Once the page she is going to is there. */
const arrived = (router: AnyRouter) =>
  new Promise<void>((resolve) => {
    const stop = router.subscribe('onLoad', () => {
      stop()
      resolve()
    })
  })

/** Reads `page` aside, as a preload, and shows it only once all of it came and
 * is still hers. One that fails says why and leaves the page as it is, and one
 * she left is not read, nor is the page she went to. `awaited`: the page, if
 * it is opening, reads only after the save. True when the page shows what was
 * read. */
export async function readAgain(
  router: AnyRouter,
  page: SavedPage,
  awaited: boolean,
) {
  if (!isOpen(router, page)) {
    if (awaited || !isNext(router, page)) return false
    // On her way back, with a read from before the answer.
    await arrived(router)
    if (!isOpen(router, page)) return false
  }
  const matches = await router.preloadRoute({
    to: '.',
    search: true,
    state: { readAgain: true },
  })
  // She left, or a newer save reads it instead.
  if (!matches || !isOpen(router, page)) return false
  // Sent elsewhere: the login ended, which the next page asks for.
  if (matches.at(-1)?.id !== page.match) return false
  const failed = matches.find(({ status }) => status !== 'success')
  if (
    matches[0] !== failed &&
    matches[0]?.context.owner?.person !== page.person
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
  return isOpen(router, page)
}
