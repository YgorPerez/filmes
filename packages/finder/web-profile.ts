// Whose profile a page of the site was drawn for (#3677). A browser opens one profile at a time for all its tabs, so a
// tab may be behind: each request a page makes to the site names the one on its screen, and the site refuses it when
// another is open. In the site's entry: nothing else goes here.

/** Whose page asks, by slug. */
export const PAGE_PROFILE = 'x-finder-profile'
/** The login it was drawn for, by a mark that opens nothing. Only what waits on
 * the device for another page names it (`pending-starts.ts`). */
export const PAGE_ACCESS = 'x-finder-access'
/** Why the profile in use did not let the request through. */
export const PROFILE_REFUSED = 'x-finder-refused'

/** A new object is another refusal, of the same reason too. */
let hear: ((refused: { reason: string }) => void) | undefined
/** `heard` gets each refusal the page has to say. */
export const onProfileRefused = (heard: typeof hear) => void (hear = heard)

/** `fetch`, of a page to its own site. */
export async function siteFetch(
  url: string,
  { method = 'GET', ...init }: RequestInit = {},
) {
  const { profile } = document.documentElement.dataset
  const headers = new Headers(init.headers)
  if (profile) headers.set(PAGE_PROFILE, profile)
  const response = await fetch(url, { ...init, method, headers })
  const refused = response.headers.get(PROFILE_REFUSED)
  // A page that does not open says so itself.
  if (refused && (method !== 'GET' || refused === 'other_profile'))
    hear?.({ reason: refused })
  return response
}
