import { BACK_TO_EXPLORE } from './tab-landings.copy'

/** Where the way back goes when the app does not know the way in: the
 * page of the Pessoa she rates for (#1102), else Explorar. A filter
 * reloads the page with the same `pessoa=`, so the way back never falls
 * to Explorar under her. */
export const ratingBack = (view: {
  person: string
  name: string
  self: boolean
}) =>
  view.self
    ? BACK_TO_EXPLORE
    : { href: `/pessoas/${view.person}`, label: view.name }
