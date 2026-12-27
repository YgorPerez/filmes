// Which part of Início is on the page (#3416): the shelves near what she sees,
// and of each the cards near it. The whole of it, some 2000 views, froze the TV
// for over a second as it opened, and every step of the remote for 0.1 s: each
// frame goes through all that is attached, posters out of sight too.

/** The cards of a shelf that are on it: from `from` up to, not with, `to`. */
export type Cards = { from: number; to: number }

/** Drawn past each end of what she sees, and how many of them she may use up
 * before the next ones come. */
const SPARE = 5
const LEFT = 2

type Shelf = {
  view: number
  /** A card and the gap after it. */
  step: number
  count: number
}

/** The cards to draw for a shelf scrolled to `offset`. `was` stays while it
 * still has enough on both sides, so a step of the remote draws nothing.
 * `held`: a card that has to be there, the one the focus lands on. */
export function cardsNear(
  {
    offset,
    view,
    step,
    count,
    held = -1,
  }: Shelf & { offset: number; held?: number },
  was?: Cards,
): Cards {
  // A shelf that has fewer cards than before stops at its last ones.
  const at = Math.max(0, Math.min(offset, count * step - view))
  const first = Math.floor(at / step)
  const end = Math.ceil((at + view) / step)
  const within = (spare: number): Cards => {
    const to = Math.min(count, Math.max(end, held + 1) + spare)
    const from = Math.min(first, held < 0 ? first : held) - spare
    return { from: Math.max(0, Math.min(from, to)), to }
  }
  const needed = within(LEFT)
  if (was && was.from <= needed.from && was.to >= needed.to && was.to <= count)
    return was
  return within(SPARE)
}

/** A row this long is drawn whole while the TV's remote rests on it. */
const WHOLE = 24

/** One more card for the row she rests on, at its end first (#4277). With all
 * of them there, an arrow held along the row makes none: three at once took
 * 0.1 s of the TV's screen. A longer row keeps to the cards near. */
export const oneMore = (was: Cards, count: number): Cards =>
  count > WHOLE || was.to - was.from >= count
    ? was
    : was.to < count
      ? { ...was, to: was.to + 1 }
      : { ...was, from: was.from - 1 }

/** The same cards in a shelf that may have other titles now, more or fewer. */
export const cardsKept = (was: Cards, shelf: Shelf) =>
  cardsNear(
    { ...shelf, offset: was.from && (was.from + SPARE) * shelf.step },
    was,
  )

/** Whether a shelf `y` down the page has its cards, with the page at `offset`:
 * from one screen away, and until it is two away. */
export function shelfNear(
  { y, height }: { y: number; height: number },
  { offset, view }: { offset: number; view: number },
  was: boolean,
) {
  const room = was ? 2 * view : view
  return y < offset + view + room && y + height > offset - room
}
