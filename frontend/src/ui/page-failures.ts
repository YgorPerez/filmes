import type { AnyRouter } from '@tanstack/react-router'
import {
  anyWaiting,
  readWaiting,
  receiveFailures,
  reportFailure,
  saveWaiting,
  waitingOf,
  type PageFailure,
} from '@filmes/finder/failure-report'

// What fails on any page of the site, on its way to the Relatórios de falha (#2929). In the entry, so it does the least:
// what says and sends a failure (`web-failure-report`) loads only once there is one, since it shares a chunk with the
// player. A page that cannot load it (no connection, or a chunk that a deploy took away) leaves the failure on the
// device, and the next page sends it.

const VERSION = import.meta.env.FINDER_VERSION
let sender: () => Promise<
  ReturnType<typeof import('@filmes/finder/web-failure-report').siteFailures>
>

/** An error as JSON keeps it, with what caused it. */
const plain = (error: unknown): unknown => {
  const { name, message, stack, cause } = (error ?? {}) as Error
  return stack && { name, message, stack, cause: plain(cause) }
}

/** Hears the failures of the page `router` draws. */
export function watchPage(router: AnyRouter) {
  const page = () => {
    const { routeId, context } = router.state.matches.at(-1) ?? {}
    return { route: routeId, who: context?.owner?.person }
  }
  sender = async () =>
    (await import('@filmes/finder/web-failure-report')).siteFailures(
      VERSION,
      page,
    )
  receiveFailures({
    leaves: async (watchers) => (await sender()).leaves(watchers),
    send: (...said) =>
      void sender()
        .then(
          (reports) => reports.send(...said),
          () =>
            saveWaiting([
              ...readWaiting(),
              {
                ...waitingOf(...said, VERSION, page()),
                raw: plain((said[0] as PageFailure).error),
              },
            ]),
        )
        .catch(() => {}),
  })
  addEventListener('error', ({ error }) => pageFailed(error))
  addEventListener('unhandledrejection', ({ reason }) => pageFailed(reason))
  addEventListener('online', sendWaitingFailures)
}

export const pageFailed = (error: unknown) =>
  reportFailure({ operation: 'page', error })

/** Sends what waits on this device, if anything does. */
export function sendWaitingFailures() {
  if (anyWaiting())
    void sender()
      .then((reports) => reports.flush())
      .catch(() => {})
}
