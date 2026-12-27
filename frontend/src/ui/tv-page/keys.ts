import type { RemoteKey } from '@filmes/finder/live'

// The keys of a TV's remote, as each browser says them (#4025): Tizen, webOS
// and Silk agree on the arrows and OK, and on little else.

export type TvKey =
  | RemoteKey
  | 'play'
  | 'pause'
  | 'playpause'
  | 'stop'
  | 'forward'
  | 'rewind'
  | 'next'

const CODES: Record<number, TvKey> = {
  13: 'ok',
  37: 'left',
  38: 'up',
  39: 'right',
  40: 'down',
  // Back: Tizen, webOS, and a keyboard's Esc and Backspace.
  10009: 'back',
  461: 'back',
  27: 'back',
  8: 'back',
  415: 'play',
  19: 'pause',
  // Tizen's one key for both, and Silk's.
  10252: 'playpause',
  179: 'playpause',
  413: 'stop',
  417: 'forward',
  228: 'forward',
  412: 'rewind',
  227: 'rewind',
  10233: 'next',
  176: 'next',
}
const NAMES: Record<string, TvKey> = {
  Enter: 'ok',
  ArrowLeft: 'left',
  ArrowUp: 'up',
  ArrowRight: 'right',
  ArrowDown: 'down',
  GoBack: 'back',
  BrowserBack: 'back',
  XF86Back: 'back',
  MediaPlay: 'play',
  MediaPause: 'pause',
  MediaPlayPause: 'playpause',
  MediaStop: 'stop',
  MediaFastForward: 'forward',
  MediaRewind: 'rewind',
  MediaTrackNext: 'next',
}
export const tvKey = ({
  key,
  keyCode,
}: Pick<KeyboardEvent, 'key' | 'keyCode'>): TvKey | undefined =>
  NAMES[key] ?? CODES[keyCode]

/** Who takes the keys; `busy` while something is on. */
export interface Taker {
  key: (key: TvKey) => boolean
  digit: (value: string) => void
  busy: () => boolean
  keep: () => void
}

/** The keys of the TV, for as long as the page is open. On some TVs Back only
 * goes back in the history, so `guard` leaves a step to go back from while
 * something is on. */
export function followKeys(video: HTMLElement) {
  let taker: Taker | undefined
  let guarded = false
  function guard() {
    if (guarded || !taker?.busy()) return
    history.pushState(null, '')
    guarded = true
  }
  window.addEventListener('popstate', () => {
    guarded = false
    taker?.key('back')
    guard()
  })
  window.addEventListener('keydown', (event) => {
    if (event.altKey || event.ctrlKey || event.metaKey) return
    if (/^\d$/.test(event.key)) return taker?.digit(event.key)
    const key = tvKey(event)
    if (key && taker?.key(key)) event.preventDefault()
  })
  // The pointer some TVs have: on the picture, it is as OK.
  video.addEventListener('click', () => taker?.key('ok'))
  const keep = () => taker?.keep()
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) keep()
  })
  window.addEventListener('pagehide', keep)
  return {
    guard,
    to(next?: Taker) {
      taker = next
    },
  }
}
