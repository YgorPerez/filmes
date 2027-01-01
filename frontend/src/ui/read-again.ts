import type { AnyRouter, ParsedLocation } from '@tanstack/react-router'
import { reportFailure } from '@filmes/finder/failure-report'
import { isRefusal } from '#/content/required'
import { AUDIO_PROFILE_PATH } from '#/content/paths'
import { SETTINGS_BACK } from './dates'
import { isPage, type SavedPage } from './preference-saves'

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
  const stop = router.subscribe('onLoad', ({ fromLocation, toLocation }) => {
    if (isPage(router.state.matches.at(-1), page)) return
    stop()
    router.clearCache({ filter: (match) => isPage(match, page) })
    // On the way back to Ajustes, replace the discarded form before the
    // next tap. The normal loader waits for saves and keeps failed choices.
    if (
      fromLocation?.pathname === AUDIO_PROFILE_PATH &&
      toLocation.pathname === SETTINGS_BACK.href &&
      page.whose === page.person &&
      router.state.matches.at(-1)?.context.owner?.person === page.person
    )
      // A failed preload is retried and reported by the navigation.
      void router
        .preloadRoute({ to: AUDIO_PROFILE_PATH })
        .catch(() => undefined)
  })
}

/** Whether `page` is open and she is not on her way out of it. */
function isOpen(router: AnyRouter, page: SavedPage) {
  const shown = router.state.matches.at(-1)
  return (
    shown?.status === 'success' &&
    isPage(shown, page) &&
    isPage(router.matchRoutes(router.latestLocation).at(-1), page)
  )
}

/** Reads `page` aside, as a preload, and shows it only once all of it came and
 * is still hers. One that fails says why and leaves the page as it is, and one
 * she left is not read, nor is the page she went to. */
export async function readAgain(router: AnyRouter, page: SavedPage) {
  if (!isOpen(router, page)) return
  const matches = await router.preloadRoute({
    to: '.',
    search: true,
    state: { readAgain: true },
  })
  // She left, or a newer save reads it instead.
  if (!matches || !isOpen(router, page)) return
  // Sent elsewhere: the login ended, which the next page asks for.
  if (!isPage(matches.at(-1), page)) return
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
    return
  }
  await router.load({ sync: true })
}
