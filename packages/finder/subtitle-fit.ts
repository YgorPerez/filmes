// Where the lines of a subtitle go by a fit of its time (#5457): the one rule
// of the server and of the pages. The Android app has it in SpeechFit
// (SpeechSync.kt).

/** Lines of the subtitle from `from` on (its own time, ms) move by `offset`. */
export type Piece = { from: number; offset: number }

export type Placement = { ratio: number; pieces: Piece[] }

/** When a line at `at` shows: `at × ratio + offset`, by the last piece that
 * begins at or before it, or by the first one. Null when it would come after
 * the next piece has begun: it is of a scene the film does not have. */
export function placed({ ratio, pieces }: Placement, at: number) {
  const next = pieces.findIndex((piece, i) => i > 0 && piece.from > at)
  const own = pieces[(next < 0 ? pieces.length : next) - 1]!
  const to = at * ratio + own.offset
  const until = pieces[next]
  return until && to >= until.from * ratio + until.offset ? null : to
}

/** A fit as the server answers it: `pieces` only with two or more, and
 * `offset` is then the first one's. */
export type SubtitleFit = { ratio: number; offset: number; pieces?: Piece[] }

/** `placed` for a fit as it comes from the server. */
export const shownAt = ({ ratio, offset, pieces }: SubtitleFit, at: number) =>
  placed({ ratio, pieces: pieces ?? [{ from: 0, offset }] }, at)
