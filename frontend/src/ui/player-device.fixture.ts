// The device a story of the player is held in, whatever the browser it runs in.

type Device = 'computer' | 'sideways' | 'upright'

let device: Device = 'computer'

/** The page asks these two of the device; every other query is the browser's. */
function answer(query: string) {
  if (query.includes('orientation: portrait')) return device === 'upright'
  if (query === '(pointer: fine)') return device === 'computer'
  return undefined
}

/** For a story's `beforeEach`. */
export function hold(next: Device) {
  return () => {
    const browser = window.matchMedia
    device = next
    window.matchMedia = (query) => {
      const says = answer(query)
      return browser.call(
        window,
        says === undefined ? query : says ? 'all' : 'not all',
      )
    }
    return () => {
      window.matchMedia = browser
    }
  }
}

/** The whole bar, on a browser as narrow as an upright phone too: there the
 * player is the small one (`small-player.stories.tsx`). */
export const wholeBar = () =>
  matchMedia('(orientation: portrait) and (max-width: 899px)').matches
    ? hold('sideways')()
    : undefined

/** Turns the phone, or puts the player on another device. */
export function turn(next: Device) {
  device = next
  document.dispatchEvent(new Event('fullscreenchange'))
}
