// What a Relatório de falha of the app says of where she is (#2930): the
// player, her pages and "Relatar problema" (#2931) all send from here.
import { useEffect, useMemo, useState } from 'react'
import { appFailures, pageBeforeYou, reportPage } from './app-failure-report'
import { AppState } from 'react-native'
import { device, lookAt, pages } from './app-device'
import { routeOf } from './app-errors'
import { atPlace, connectionLost, screenSeen } from './app-openings'
import { isOnline } from './connection'
import { type Screen, type ShelfScreen } from './app-screens'
import { receiveFailures } from './failure-report'
import { pathRoute, screenPath } from './routes'
import { secretShown, tellSecrets } from './secret-on-screen'
import { staysOpen } from './update-restart'

/** Keeps the page she is on for what fails there, and gives the button's
 * action. `guest`: she is in an invitation. */
export function useReports({
  screen,
  shell,
  guest,
  pathname: routed,
  segments,
}: {
  screen: Screen
  shell?: ShelfScreen
  guest: boolean
  pathname: string
  segments: Parameters<typeof routeOf>[0]
}) {
  useEffect(
    () =>
      receiveFailures(
        appFailures(
          (action, body) => device.call(action, body),
          () => guest,
        ),
      ),
    [guest],
  )
  const people = JSON.stringify(
    shell ? [shell.chooser, ...shell.viewers].map((v) => v.person) : [],
  )
  // The page's own path: the phone's router reaches it a moment after the
  // screen, and the TV's stays put. A page on its way has none, and she is on
  // the last one.
  const path = screenPath(screen, device.television)
  const [last, setLast] = useState(routed)
  if (path && path !== last) setLast(path)
  const pathname = device.television ? last : routed
  const route = device.television ? pathRoute(last) : routeOf(segments)
  const place = useMemo(
    () => ({
      route,
      film: /\/(tt\d{7,10})(?:\/|$)/.exec(pathname)?.[1],
      watchers: [...new Set(JSON.parse(people) as string[])],
      guest,
    }),
    [route, pathname, people, guest],
  )
  useEffect(() => lookAt(place), [place])
  useEffect(() => {
    void device
      .call(
        'falha',
        JSON.stringify({
          route: place.route,
          watchers: place.watchers,
          guest: place.guest,
        }),
      )
      // Best-effort native route sync for UI FPS telemetry; failure must not disrupt navigation.
      .catch(() => undefined)
  }, [place.route, place.watchers, place.guest])
  useEffect(
    () => atPlace({ path: pathname, watchers: place.watchers }),
    [pathname, place],
  )
  // The player and another app put this one behind: she waits for no screen.
  useEffect(() => {
    const listener = AppState.addEventListener('change', (state) =>
      screenSeen(state === 'active'),
    )
    const stop = pages.listen(({ kind }) => {
      if (kind === 'offline' && !isOnline()) connectionLost()
    })
    return () => {
      listener.remove()
      stop()
    }
  }, [])
  // Android's pictures of the app leave it out too.
  useEffect(
    () =>
      tellSecrets((secrets) => {
        device.call('segredo', JSON.stringify(secrets)).catch(() => undefined)
      }),
    [],
  )
  const [visited] = useState(pageBeforeYou)
  const owner = device.television ? shell?.chooser.person : undefined
  const title = screen.kind === 'shelf' ? screen.film?.title : undefined
  useEffect(
    () => visited.see(owner, path, title),
    [visited, owner, path, title],
  )
  /** "Relatar problema" of the page she is on; on the TV, from Você, of the
   * one before it. */
  return (child?: boolean) => {
    staysOpen()
    const { place: about, ...said } = visited.reported(owner, place, title)
    reportPage((action, body) => device.call(action, body), about, {
      ...said,
      child,
      ...(secretShown() && { secret: true }),
    })
  }
}
