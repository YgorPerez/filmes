import { inPage, watchShape, wholeNow } from './player-panel-shape'

type Place = { top: number; seen: boolean }

/** What scrolls around the player: a title's sheet, or the page. */
const scrollerOf = (box: HTMLElement) =>
  box.closest<HTMLElement>('[data-sheet-body]') ?? document.documentElement

function placeOf(box: HTMLElement): Place {
  const { top, bottom } = box.getBoundingClientRect()
  return {
    top: scrollerOf(box).scrollTop,
    seen: bottom > 0 && top < innerHeight,
  }
}

/** Turned sideways or whole, the page under the player of an upright phone is
 * laid out anew: upright and in the page again, she is where she was (#3941).
 * Sideways in the page, a player she saw is still in view, and a scroll of
 * hers there is the new place. */
export function keepPagePlace(box: HTMLElement) {
  let kept: Place | undefined
  let away = !inPage()
  const look = () => {
    if (!away && inPage()) kept = placeOf(box)
  }
  const forget = () => {
    if (away && !wholeNow()) kept = undefined
  }
  const change = () => {
    const was = away
    away = !inPage()
    if (wholeNow() || !kept) return
    if (!away) {
      if (was) scrollerOf(box).scrollTo({ top: kept.top, behavior: 'instant' })
    } else if (kept.seen)
      // The frame's own margins keep it clear of the app's bar.
      box.querySelector('[data-player]')?.scrollIntoView({ block: 'nearest' })
  }
  look()
  const stop = new AbortController()
  const heard = { signal: stop.signal, passive: true, capture: true }
  addEventListener('scroll', look, heard)
  for (const move of ['touchmove', 'wheel'])
    addEventListener(move, forget, heard)
  const unwatch = watchShape(change)
  return () => {
    stop.abort()
    unwatch()
  }
}
