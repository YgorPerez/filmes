import { HOUSEHOLD_LINK_PATH, SIGN_IN_RETURN } from './app-links.ts'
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
const households = mailbox<string>()

/** Hears each link's page, the one that launched the app first. */
export const listenLinks = pages.listen
/** Hears the browser's return from her sign-in (#3198). Its code goes to
 * the native side whole: no page, route or report ever has it. */
export const listenReturns = returns.listen
/** Hears the Link da Casa (#3206), once each: it goes to the native side
 * whole, which keeps its key. No page, route or report ever has it. */
export const listenHouseholdLinks = households.listen

const RETURN = new RegExp(`^https?://[^/?#]+${SIGN_IN_RETURN}\\?`)
/** The site's address, or the button of its page (`householdIntent`). The
 * native side checks the rest of it, the site above all. */
const HOUSEHOLD = new RegExp(
  `^(?:https?://[^/?#]+|finder:/)${HOUSEHOLD_LINK_PATH}(?:[/?#]|$)`,
)

/** Expo Router's hook on a link (app/+native-intent.ts): a launch starts on
 * Início, where the link's page then opens; later the router stays put. The
 * player's, the guest's and the pairing's `finder://` links have handlers of
 * their own. */
export function redirectSystemPath({
  path,
  initial,
  returning = false,
}: {
  path: string
  initial: boolean
  /** Android made the activity again, with the link that first opened it
   * (#3633): its page was already opened. */
  returning?: boolean
}) {
  const household = HOUSEHOLD.test(path)
  const place = household ? null : linkPlace(path)
  if (household) households.put(path)
  else if (RETURN.test(path)) returns.put(path)
  else if (place && !(initial && returning)) pages.put(place)
  return initial ? '/' : null
}
