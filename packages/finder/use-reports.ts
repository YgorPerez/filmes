// What a Relatório de falha of the app says of where she is (#2930): the
// player, her pages and "Relatar problema" (#2931) all send from here.
import { useEffect, useMemo } from 'react'
import { appFailures, reportPage } from './app-failure-report'
import { device, lookAt } from './app-device'
import { routeOf } from './app-errors'
import { type Screen, type ShelfScreen } from './app-screens'
import { receiveFailures } from './failure-report'

/** Keeps the page she is on for what fails there, and gives the button's
 * action. `guest`: she is in an invitation. */
export function useReports({
  screen,
  shell,
  guest,
  pathname,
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
  const route = routeOf(segments)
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
  /** "Relatar problema" of the page she is on. */
  return (child?: boolean) =>
    reportPage((action, body) => device.call(action, body), place, {
      title: screen.kind === 'shelf' ? screen.film?.title : undefined,
      child,
    })
}
