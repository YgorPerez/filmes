import { linkRoute } from '../routes'

/** A link that opens the app (#2755): a site path, from the site or as
 * `finder://`, goes to its route. The player's, the guest's and the pairing's
 * `finder://` links stay with their own handlers, and the router stays put. */
export function redirectSystemPath({
  path,
  initial,
}: {
  path: string
  initial: boolean
}) {
  return linkRoute(path) ?? (initial ? '/' : null)
}
