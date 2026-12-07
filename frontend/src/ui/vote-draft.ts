// The swipe in progress on the Link da Sessão, kept in this browser's
// localStorage until she sends (#967): a reload mid-swipe used to start
// again at "Filme 1 de 5" with every Voto lost. Per Sessão and Presente
// (Mudar votos apart), by film: a redo between the reload and her next
// card keeps the Votos on the films still in the deck, in order. Storage
// that throws or is missing keeps nothing, and the deck works as before.
// Code, not a piece.

import { useHydrated } from '@tanstack/react-router'
import { useEffect, useState } from 'react'
import { openStorage } from './billboard-marks'
import type { Vote } from './vote-swipe'

const VOTES: ReadonlySet<string> = new Set([
  'yes',
  'no',
  'like',
  'dislike',
  'never',
])

/** The key of one Presente's draft on one Session. */
export const draftKey = (session: string, person: string, revote: boolean) =>
  `filmes-votos:${session}:${person}${revote ? ':mudar' : ''}`

/** The Votos kept under `key`, as the deck's answers: the longest run of
 * `films`, from the first, that each has one. */
export function readDraft(key: string, films: readonly string[]): Vote[] {
  try {
    const kept: unknown = JSON.parse(openStorage()?.getItem(key) ?? '{}')
    if (typeof kept !== 'object' || kept === null) return []
    const byFilm = kept as Record<string, unknown>
    const votes: Vote[] = []
    for (const film of films) {
      const vote = byFilm[film]
      if (typeof vote !== 'string' || !VOTES.has(vote)) break
      votes.push(vote as Vote)
    }
    return votes
  } catch {
    return []
  }
}

/** Keeps `votes` on `films` under `key`; none, the draft goes. */
export function writeDraft(
  key: string,
  films: readonly string[],
  votes: readonly Vote[],
): void {
  try {
    const store = openStorage()
    if (votes.length === 0) store?.removeItem(key)
    else
      store?.setItem(
        key,
        JSON.stringify(
          Object.fromEntries(votes.map((vote, i) => [films[i], vote])),
        ),
      )
  } catch {
    // Full or blocked: the draft is only a convenience.
  }
}

/** The draft's place in the deck: once the page hydrates, the Votos kept
 * come back (`restore`, during that render, as React derives state), and
 * from then on each change is kept. Before that, nothing is written: the
 * deck's first render, empty, would erase the draft. */
export function useDraft(
  key: string | null,
  films: readonly string[],
  votes: readonly Vote[],
  /** Sets the deck's Votos: the state setter of the component that calls
   * this hook. */
  restore: (votes: Vote[]) => void,
) {
  const hydrated = useHydrated()
  const ids = films.join(',')
  const deck = key === null ? null : `${key}|${ids}`
  const [read, setRead] = useState<string | null>(null)
  if (hydrated && deck !== null && read !== deck) {
    setRead(deck)
    const kept = readDraft(key!, films)
    if (kept.length > 0) restore(kept)
  }
  useEffect(() => {
    if (key !== null && read === `${key}|${ids}`)
      writeDraft(key, ids.split(','), votes)
  }, [key, ids, votes, read])
}
