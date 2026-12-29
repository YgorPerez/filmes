import type { AnyRouter } from '@tanstack/react-router'
import {
  anyWaiting,
  rawOf,
  readWaiting,
  receiveFailures,
  reportFailure,
  saveWaiting,
  waitingOf,
  type PageFailure,
} from '@filmes/finder/failure-report'

import { ownerQuery } from '#/content/owner'
import { isRefusal, OWNER_REQUIRED } from '#/content/required'

// What fails on any page of the site, on its way to the Relatórios de falha (#2929). In the entry, so it does the least:
// what says and sends a failure (`web-failure-report`) loads only once there is one. A page that cannot load it (no connection, or a chunk that a deploy took away) leaves the failure on the
// device, and the next page sends it.

const VERSION = import.meta.env.FINDER_VERSION
/** The page is on its way out: what it says now goes with the next one. */
let leaving = false
/** Sends to the login whoever has none by now. */
let askLogin: (() => Promise<void>) | undefined
let sender: () => Promise<
  ReturnType<typeof import('@filmes/finder/web-failure-report').siteFailures>
>

/** Hears the failures of the page `router` draws. */
export function watchPage(router: AnyRouter) {
  const page = () => {
    const { routeId, context } = router.state.matches.at(-1) ?? {}
    return { route: routeId, who: context?.owner?.person }
  }
  askLogin = async () => {
    const { matches } = router.state
    // Only a page that did not open: any other stays as she left it.
    if (!matches.some(({ status }) => status === 'error')) return
    const { queryClient } = router.options.context
    const before = queryClient.getQueryData(ownerQuery.queryKey)
    const owner = await queryClient.fetchQuery({ ...ownerQuery, staleTime: 0 })
    // The gate of `_owner` runs again, now with nobody logged in.
    if (before && !owner) await router.invalidate()
  }
  sender = async () =>
    (await import('@filmes/finder/web-failure-report')).siteFailures(
      VERSION,
      page,
    )
  receiveFailures({
    leaves: async (watchers) => (await sender()).leaves(watchers),
    send: (failure, watchers) => {
      // As it failed: what sends it may take a while to load (#5282).
      const how =
        failure.operation === 'playback'
          ? undefined
          : {
              hidden: document.visibilityState === 'hidden',
              offline: !navigator.onLine,
            }
      const said = [{ ...failure, ...how }, watchers] as const
      const keep = () =>
        saveWaiting([
          ...readWaiting(),
          {
            ...waitingOf(...said, VERSION, page()),
            raw: rawOf((said[0] as PageFailure).error),
            leaving,
          },
        ])
      if (leaving) return keep()
      void sender()
        .then((reports) => reports.send(...said), keep)
        .catch(() => {})
    },
  })
  addEventListener('pagehide', () => (leaving = true))
  addEventListener('pageshow', () => (leaving = false))
  addEventListener('error', ({ error }) => pageFailed(error))
  addEventListener('unhandledrejection', ({ reason }) => pageFailed(reason))
  addEventListener('online', sendWaitingFailures)
}

/** A read that took a page's whole time is not told here: the opening says
 * that it was slow (`page-openings.ts`). */
export function pageFailed(error: unknown) {
  const { code, message } = (error ?? {}) as { code?: unknown } & Partial<Error>
  if (message === OWNER_REQUIRED)
    // Whoever cannot be asked for now stays on the page that did not open.
    void askLogin?.().catch(() => {})
  // What the profile or the login does not open is no failure.
  if (code !== 'timeout' && !isRefusal(error))
    reportFailure({ operation: 'page', error })
}

/** Sends what waits on this device, if anything does. */
export function sendWaitingFailures() {
  if (anyWaiting())
    void sender()
      .then((reports) => reports.flush())
      .catch(() => {})
}
