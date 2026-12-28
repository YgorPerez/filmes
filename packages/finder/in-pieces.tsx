// A page comes in pieces (#4875): what she sees of it first, and what is under
// the fold in drawings of its own right after. The whole of it in one drawing
// held the Fire TV for 0.8 s with no frame, and a press waited for it.
import { startTransition, useEffect, useState, type ReactElement } from 'react'

/** How many of `count` pieces are drawn so far. The first ones fill the screen,
 * so nothing she sees comes late; a press goes before the next ones. Once all
 * of them came, what is added comes at once: a list that reads on would take
 * the end of the first ones for its own. */
export function usePieces(
  count: number,
  {
    first,
    step = 1,
    waits = !count,
  }: {
    /** How many come with the page: all that show, and up to the one the TV's
     * focus lands on. */
    first: number
    /** How many come in each drawing after that. */
    step?: number
    /** The rest of them is still being read. */
    waits?: boolean
  },
) {
  const [asked, ask] = useState(first)
  const drawn = Math.max(asked, first)
  const missing = drawn < count
  if (!missing && !waits && drawn !== Infinity) ask(Infinity)
  useEffect(() => {
    if (missing) startTransition(() => ask(drawn + step))
  }, [missing, drawn, step])
  return drawn
}

/** `pieces`, in the order they stand on the page. One already there is not
 * drawn again as others come. */
export function InPieces({
  pieces,
  ...how
}: Parameters<typeof usePieces>[1] & {
  /** Each with its key. */
  pieces: readonly ReactElement[]
}) {
  return pieces.slice(0, usePieces(pieces.length, how))
}

/** How many posters come with a grid: the lines that fill `height`, and those
 * around the one at `landing`, so Down from it has where to go. */
export function firstPosters(
  { columns, cardWidth }: { columns: number; cardWidth: number },
  height: number,
  landing = -1,
) {
  const seen = Math.ceil(height / (cardWidth * 1.5)) + 1
  return columns * Math.max(seen, Math.floor(landing / columns) + 3)
}
