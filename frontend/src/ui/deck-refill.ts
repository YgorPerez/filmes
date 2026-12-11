import type { DeckFilm } from '#/platform/session-votes'

// The same N films for everyone (#1511): while she swipes, another
// Presente's não takes a film out and the Session is redone with the next
// one in its place. The cards she has not reached follow: a film that left
// the screen gives its place to a film of the screen her deck does not
// have yet, in the screen's order. The cards she already answered stay as
// they are, and the films that came in for them are the ones that "chegou
// depois" once she sends (#939). Every card she has not reached takes the
// screen's `match` too: whether her yes on it ends the voting.

/** Her deck with the cards from `reached` on following `screen`, the
 * current screen's films; the same array when nothing changed. */
export function refillDeck<F extends Pick<DeckFilm, 'id' | 'mine' | 'match'>>(
  deck: readonly F[],
  reached: number,
  screen: readonly F[],
): readonly F[] {
  const now = new Map(screen.map((film) => [film.id, film]))
  const held = new Set(deck.map((film) => film.id))
  const spare = screen.filter((film) => !held.has(film.id) && !film.mine)
  let changed = false
  const next = deck.map((film, i) => {
    if (i < reached) return film
    const current = now.get(film.id)
    const replaced = current ?? spare.shift()
    if (replaced === undefined) return film
    if (replaced.id !== film.id || replaced.match !== film.match) changed = true
    return replaced
  })
  return changed ? next : deck
}
