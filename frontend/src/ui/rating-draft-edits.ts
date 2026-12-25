import type { Draft } from './rating-draft'

// What a Nota, "Tirar", "Voltar ao anterior" and Pronto do to the draft (`rating-draft.ts`). Apart from it, because
// Explorar's grid only reads the draft.

/** After Pronto: written, the sent Notas leave; refused, they stay. */
export function settle(draft: Draft, written: boolean): Draft {
  if (draft.sent.length === 0) return draft
  if (!written) return { ...draft, sent: [] }
  const ratings = { ...draft.ratings }
  for (const id of draft.sent) delete ratings[id]
  const sent = new Set(draft.sent)
  const history = draft.history.filter((id) => !sent.has(id))
  return { ...draft, ratings, sent: [], history }
}

/** The history with `film` last. */
const last = (history: readonly string[], film: string) => [
  ...history.filter((id) => id !== film),
  film,
]

/** The draft with the film's Nota, given or changed: not the one Pronto has
 * on its way, whose answer leaves it. */
export const withRating = (
  draft: Draft,
  film: { id: string; title: string; year: number | null },
  rating: number,
): Draft => ({
  ...draft,
  ratings: {
    ...draft.ratings,
    [film.id]: { title: film.title, year: film.year, rating },
  },
  sent: draft.sent.filter((id) => id !== film.id),
  history: last(draft.history, film.id),
})

/** The draft without the film's Nota ("Tirar"). */
export function withoutRating(draft: Draft, film: string): Draft {
  const ratings = { ...draft.ratings }
  delete ratings[film]
  return {
    ...draft,
    ratings,
    history: draft.history.filter((id) => id !== film),
  }
}

/** The film of the last Nota or "Não vi" still in the draft, if any. */
export const lastTaken = (draft: Draft): string | undefined =>
  draft.history.at(-1)

/** The draft without its last Nota or "Não vi" ("Voltar ao anterior"): the
 * film comes back to the card. */
export function undoLast(draft: Draft): Draft {
  const film = lastTaken(draft)
  if (film === undefined) return draft
  const ratings = { ...draft.ratings }
  delete ratings[film]
  return {
    ...draft,
    ratings,
    skipped: draft.skipped.filter((id) => id !== film),
    history: draft.history.slice(0, -1),
  }
}

/** The draft as Pronto leaves: its Notas on their way. */
export const sending = (draft: Draft): Draft => ({
  ...draft,
  sent: Object.keys(draft.ratings),
})
