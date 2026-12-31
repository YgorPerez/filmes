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

/** What a shelf has past each end. */
type Room = { spare: number; left: number }
const ROOM: Room = { spare: SPARE, left: LEFT }

/** A TV's shelf she is not on has only the cards she sees (#4277): ten of them
 * took the Fire Stick half a second, and a held arrow goes through one shelf
 * after another. */
export const SEEN: Room = { spare: 0, left: 0 }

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
    opening = false,
  }: Shelf & { offset: number; held?: number; opening?: boolean },
  was?: Cards,
  room = ROOM,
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
  const needed = within(room.left)
  if (was && was.from <= needed.from && was.to >= needed.to && was.to <= count)
    return was
  // The TV's page opens with just enough for the first layout to keep both
  // arrow targets (#4828, #4874). The first scroll to another card gets the
  // usual spare room.
  return opening ? needed : within(room.spare)
}

/** A row this long is drawn whole while the TV's remote rests on it: an arrow
 * held along it makes no card (#4277). On a shelf of 24, windows of 8 and 12
 * cards left holes under a held arrow, and with 12 quick arrows were lost
 * (#4408). A longer one keeps to those near. */
export const WHOLE = 24

/** One card nearer to `goal`, which holds part of `was`: what is missing first,
 * at the end and then at the start, and then what is too much. The same once it
 * is there. */
export function oneTowards(was: Cards, goal: Cards): Cards {
  const { from, to } = was
  if (to < goal.to) return { from, to: to + 1 }
  if (from > goal.from) return { from: from - 1, to }
  if (to > goal.to) return { from, to: to - 1 }
  if (from < goal.from) return { from: from + 1, to }
  return was
}

/** The same cards in a shelf that may have other titles now, more or fewer. */
export const cardsKept = (was: Cards, shelf: Shelf, room = ROOM) =>
  cardsNear(
    { ...shelf, offset: was.from && (was.from + room.spare) * shelf.step },
    was,
    room,
  )

/** Whether a shelf has its cards in the page's first drawing. The TV draws the
 * one the remote lands on, and the next right after it: she gets the focus
 * before the cards she is not on (#4874). Back in the middle of the page it
 * draws the one over it too: with no card there, Up is lost, or goes past it. */
export const opensWithCards = (number: number, from: number, tv: boolean) =>
  number === from || number === from - 1 || (!tv && number === from + 1)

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
