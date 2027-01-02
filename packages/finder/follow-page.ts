import { useLayoutEffect, useRef, useState } from 'react'
import type { useNavigationContainerRef, useRouter } from 'expo-router'
import { routeMove, samePath, tabMove, tabState, titlePush } from './routes'

type Container = ReturnType<typeof useNavigationContainerRef>

/** Takes the router to the page she sees, at `path` (#2755), in the same
 * drawing (#3416): when it went after, her tab was lit in the next page's
 * colours over the page she was leaving, which came back for some frames once
 * the skeleton between the two was gone. */
export function useFollowPage({
  path,
  navigating,
  pathname,
  router,
  container,
  television,
}: {
  path: string | undefined
  navigating: boolean
  /** Where the router is. */
  pathname: string
  router: Pick<ReturnType<typeof useRouter>, 'push' | 'dismissTo' | 'replace'>
  container: Pick<Container, 'getRootState' | 'dispatchSync' | 'dispatch'>
  television: boolean
}) {
  const written = useRef<string>(undefined)
  // The paths she came through, as the router's stack holds them: a page
  // she goes back to is still there, as she left it.
  const history = useRef<string[]>(undefined)
  function follow(path: string) {
    const { move, stack } = (television ? routeMove : tabMove)(
      history.current ?? [pathname],
      path,
    )
    history.current = stack
    written.current = path
    if (move === 'push') {
      // Waiting in the queue drew the page she is leaving once more before
      // the title (#4871). Behind another move it still waits its turn.
      const title =
        !television && !navigating && titlePush(container.getRootState(), path)
      if (title) container.dispatchSync(title)
      else router.push(path)
    } else if (move === 'pop') router.dismissTo(path)
    else if (move === 'reset') router.replace(path)
    else if (move === 'tab') {
      const state = container.getRootState()
      const next = tabState(state, path)
      // The router's own actions, and `dispatch`, wait in a queue until this
      // drawing is on the screen.
      if (!next) return router.dismissTo(path)
      const action = { type: 'RESET', payload: next, target: state.key }
      // Keep Back and any tab tapped before the push drains in order
      // (#5429). A synchronous tab switch would lose to the queued reset.
      if (navigating || samePath(path, pathname)) container.dispatch(action)
      else container.dispatchSync(action)
    }
  }
  useLayoutEffect(() => {
    if (path && path !== written.current) follow(path)
  })
}

/** What is drawn (#3416): the last `next` whose page, at `path`, the router
 * has come to. A push waits in the router's queue, and without this the
 * skeleton went and the colours changed over the page she was leaving. One
 * with no path is drawn over the page she is on, and the TV draws its page
 * with no router (`TvShell`). */
export function useArrived<T>(
  next: T,
  same: (a: T, b: T) => boolean,
  path: string | undefined,
  pathname: string,
  television: boolean,
): T {
  const [kept, keep] = useState({ next, pathname })
  const arrived =
    television ||
    path === undefined ||
    samePath(path, pathname) ||
    // Another page than the one she asked for: nothing more is on its way.
    pathname !== kept.pathname
  if (!arrived) return kept.next
  if (pathname !== kept.pathname || !same(next, kept.next))
    keep({ next, pathname })
  return next
}
