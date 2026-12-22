import { linkPlace, type Place } from './routes.ts'

// The links that open the app (#2868). The app opens the page itself and
// takes the router to it (`routeMove`), as for a page she taps. The router
// must not take the link: from one film to another it rewrites the route she
// is on, so the page under it never changes, and it drops the query.

let waiting: Place | undefined
let open: ((place: Place) => void) | undefined

/** Hears each link's page, the one that launched the app first. */
export function listenLinks(next: (place: Place) => void) {
  open = next
  const place = waiting
  waiting = undefined
  if (place) next(place)
  return () => {
    if (open === next) open = undefined
  }
}

/** Expo Router's hook on a link (app/+native-intent.ts): a launch starts on
 * Início, where the link's page then opens; later the router stays put. The
 * player's, the guest's and the pairing's `finder://` links have handlers of
 * their own. */
export function redirectSystemPath({
  path,
  initial,
}: {
  path: string
  initial: boolean
}) {
  const place = linkPlace(path)
  if (place && open) open(place)
  else if (place) waiting = place
  return initial ? '/' : null
}
