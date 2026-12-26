import { useEffect, useLayoutEffect, useState, type RefObject } from 'react'
import { useKeptEntry } from './kept-choice'

// Back finds the card she was at (#3474). The router puts the scroll where it was, but the browser only guesses how
// tall the cards it skips are, and the guesses of two visits differ: so the card itself is kept, with its place on the
// screen, and the page is set by it.

type CardPlace = { card: string; top: number }

const topOf = (card: Element) => card.getBoundingClientRect().top

/** The first card on the screen, or none while the list is under it. */
function cardAt(list: Element): CardPlace | undefined {
  const at = [...list.querySelectorAll('li[id]:not([hidden])')].find(
    (card) => card.getBoundingClientRect().bottom > 0,
  )
  const top = at && topOf(at)
  return at && top !== undefined && top < window.innerHeight
    ? { card: at.id, top }
    : undefined
}

function bringBack(list: Element, { card, top }: CardPlace) {
  const at = list.querySelector(`[id="${CSS.escape(card)}"]`)
  const scroller = list.closest('[data-sheet-body]') ?? window
  if (at) scroller.scrollBy({ top: topOf(at) - top, behavior: 'instant' })
}

/** Keeps her card with the page's entry, under `part`, and brings it back.
 * True for the first frames of a return: every card is laid out then, and the
 * browser remembers how tall each is. */
export function useCardPlace(
  part: string,
  list: RefObject<Element | null>,
  /** The list opens with the page. */
  asLeft: boolean,
) {
  const [kept, keep] = useKeptEntry<CardPlace | null>(part)
  const [back, setBack] = useState(asLeft && kept !== undefined)
  useLayoutEffect(() => {
    const page = list.current
    return () => keep((page && cardAt(page)) ?? null)
  }, [keep, list])
  useEffect(() => {
    if (!back) return
    // After the router's own scroll, and again once all of it is drawn.
    let frame = requestAnimationFrame(() => {
      if (kept && list.current) bringBack(list.current, kept)
      frame = requestAnimationFrame(() => {
        if (kept && list.current) bringBack(list.current, kept)
        setBack(false)
      })
    })
    return () => cancelAnimationFrame(frame)
  }, [back, kept, list])
  return back
}
