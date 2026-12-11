import { VOTE_BATCH_SIZE } from '#/content/session-votes-address'
import type { Vote } from './vote-swipe'

// Each não saved at once, and the refill when her deck ends (#1586, map
// #1503). Her não is her Trocado the moment she taps it, and the Session
// is redone in the background; her sims and Vis still go when she sends.
// Her own cards don't move while she swipes: only once her deck ends with
// no sim does a batch of 5 films come at its end, from the rebuilt list,
// without what she already has. A batch that also ends with no sim asks
// "Nada agradou?" instead of a third. Desfazer of a saved não takes it
// back on the server: the card that came in its place and that she has
// not reached goes, and a batch not shown yet is worked out again.

/** The films a batch brings. */
export const BATCH_SIZE = VOTE_BATCH_SIZE

/** What comes once she answered her last card: send (she gave a sim),
 * a batch (her first deck had none), or Nada agradou? (her batch had
 * none either). Without saving each não (no `live`), always send. */
export function afterDeck(
  votes: readonly Vote[],
  batched: boolean,
): 'send' | 'batch' | 'ask' {
  if (votes.includes('yes')) return 'send'
  return batched ? 'ask' : 'batch'
}

/** The batch out of her next round, up to `BATCH_SIZE` films she does not
 * have yet, in the round's order. */
export function batchOf<F extends { id: string }>(
  round: readonly F[],
  held: readonly { id: string }[],
): F[] {
  const have = new Set(held.map((film) => film.id))
  return round.filter((film) => !have.has(film.id)).slice(0, BATCH_SIZE)
}

/** Her nãos to save and to take back: the nãos she has now against those
 * already saved. A Nunca mais is no não here: it goes when she sends. */
export function noChanges(
  films: readonly { id: string }[],
  votes: readonly Vote[],
  saved: ReadonlySet<string>,
): { save: string[]; undo: string[] } {
  const now = new Set(
    films.filter((_, i) => votes[i] === 'no').map((film) => film.id),
  )
  return {
    save: [...now].filter((film) => !saved.has(film)),
    undo: [...saved].filter((film) => !now.has(film)),
  }
}

/** Her deck once she took a saved não back: the cards from `reached` on
 * whose film came in in its place go, and a batch she has not reached
 * yet (`batchAt`, where it starts) goes whole, to be worked out again. */
export function afterUndo<F extends { id: string }>(
  films: readonly F[],
  reached: number,
  batchAt: number | null,
  replacements: readonly string[],
): { films: readonly F[]; batchAt: number | null } {
  if (batchAt !== null && reached < batchAt)
    return { films: films.slice(0, batchAt), batchAt: null }
  const gone = new Set(replacements)
  const next = films.filter((film, i) => i < reached || !gone.has(film.id))
  return {
    films: next.length === films.length ? films : next,
    batchAt,
  }
}
