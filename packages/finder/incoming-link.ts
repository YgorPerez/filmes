import { SIGN_IN_RETURN } from './app-links.ts'
import { linkPlace, type Place } from './routes.ts'

// The links that open the app (#2868). The app opens the page itself and
// takes the router to it (`routeMove`), as for a page she taps. The router
// must not take the link: from one film to another it rewrites the route she
// is on, so the page under it never changes, and it drops the query.

/** One listener, which hears first what came before it. */
function mailbox<T>() {
  let waiting: T | undefined
  let open: ((item: T) => void) | undefined
  return {
    put(item: T) {
      if (open) open(item)
      else waiting = item
    },
    listen(this: void, next: (item: T) => void) {
      open = next
      const item = waiting
      waiting = undefined
      if (item) next(item)
      return () => {
        if (open === next) open = undefined
      }
    },
  }
}

const pages = mailbox<Place>()
const returns = mailbox<string>()

/** Hears each link's page, the one that launched the app first. */
export const listenLinks = pages.listen
/** Hears the browser's return from her sign-in (#3198). Its code goes to
 * the native side whole: no page, route or report ever has it. */
export const listenReturns = returns.listen

const RETURN = new RegExp(`^https?://[^/?#]+${SIGN_IN_RETURN}\\?`)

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
  if (RETURN.test(path)) returns.put(path)
  else if (place) pages.put(place)
  return initial ? '/' : null
}
