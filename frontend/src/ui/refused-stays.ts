import { lazyRouteComponent } from '@tanstack/react-router'

/** What says why the profile in use did not open something (#3677), loaded
 * when there is something to say. */
export const Refused = lazyRouteComponent(() => import('./profile-refused'))

/** Before the page the server drew comes alive (the router's `hydrate`): one
 * that says why it is closed keeps saying so. */
export const refusedStays = async () => {
  if (document.getElementById('refused')) await Refused.preload?.()
}
