// The swipe in progress on the Link da Sessão, kept in this browser's
// localStorage until she sends (#967): a reload mid-swipe used to start
// again at "Filme 1 de 5" with every Voto lost. Each film keeps its
// reveria too (#1211): the review showed "Já vi, mas reveria" kept, and a
// reload dropped it. Per Sessão and Presente (Mudar votos apart), by
// film: a redo between the reload and her next card keeps the Votos on
// the films still in the deck, in order. Storage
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

/** What a draft gives back: the Votos, as the deck's answers, and the
 * films she said she would rewatch (#401). */
export type Draft = { votes: Vote[]; rewatch: string[] }

const NO_DRAFT: Draft = { votes: [], rewatch: [] }

/** One film's entry: the Vote alone, or `{ vote, rewatch: true }` when she
 * marked the reveria (the vote may be missing: marked on the card she is
 * on, before she answers it). */
function entryOf(kept: unknown): { vote?: Vote; rewatch: boolean } {
  const isVote = (v: unknown): v is Vote =>
    typeof v === 'string' && VOTES.has(v)
  if (isVote(kept)) return { vote: kept, rewatch: false }
  if (typeof kept !== 'object' || kept === null) return { rewatch: false }
  const { vote, rewatch } = kept as Record<string, unknown>
  return { vote: isVote(vote) ? vote : undefined, rewatch: rewatch === true }
}

/** The draft kept under `key`: the Votos of the longest run of `films`,
 * from the first, that each has one, and the reveria on any of `films`. */
export function readDraft(key: string, films: readonly string[]): Draft {
  try {
    const kept: unknown = JSON.parse(openStorage()?.getItem(key) ?? '{}')
    if (typeof kept !== 'object' || kept === null) return NO_DRAFT
    const byFilm = kept as Record<string, unknown>
    const votes: Vote[] = []
    let running = true
    const rewatch: string[] = []
    for (const film of films) {
      const { vote, rewatch: again } = entryOf(byFilm[film])
      if (again) rewatch.push(film)
      if (running && vote) votes.push(vote)
      else running = false
    }
    return { votes, rewatch }
  } catch {
    return NO_DRAFT
  }
}

/** Keeps `votes` on `films`, and the reveria on `rewatch`, under `key`;
 * none of either, the draft goes. */
export function writeDraft(
  key: string,
  films: readonly string[],
  votes: readonly Vote[],
  rewatch: ReadonlySet<string> = new Set(),
): void {
  try {
    const store = openStorage()
    const marked = films.filter((film) => rewatch.has(film))
    if (votes.length === 0 && marked.length === 0) {
      store?.removeItem(key)
      return
    }
    const byFilm: Record<string, unknown> = Object.fromEntries(
      votes.map((vote, i) => [films[i], vote]),
    )
    for (const film of marked) {
      const vote = byFilm[film]
      byFilm[film] =
        vote === undefined ? { rewatch: true } : { vote, rewatch: true }
    }
    store?.setItem(key, JSON.stringify(byFilm))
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
  rewatch: ReadonlySet<string>,
  /** Sets the deck's Votos and reveria: the state setters of the component
   * that calls this hook. */
  restore: (draft: Draft) => void,
) {
  const hydrated = useHydrated()
  const ids = films.join(',')
  const deck = key === null ? null : `${key}|${ids}`
  const [read, setRead] = useState<string | null>(null)
  if (hydrated && deck !== null && read !== deck) {
    setRead(deck)
    const kept = readDraft(key!, films)
    if (kept.votes.length > 0 || kept.rewatch.length > 0) restore(kept)
  }
  useEffect(() => {
    if (key !== null && read === `${key}|${ids}`)
      writeDraft(key, ids.split(','), votes, rewatch)
  }, [key, ids, votes, rewatch, read])
}
