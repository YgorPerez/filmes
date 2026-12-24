import { useState, useSyncExternalStore } from 'react'
import { parseDraft, storedDraft, subscribeDraft } from './rating-draft'

// What waits for Pronto in Explorar (#569), as the posters read it: the film whose stars are open, and what the draft
// holds. Her own Notas wait in the one draft of the browser (`rating-draft.ts`, #923); a "Vi sem nota", and all of
// another Pessoa's, only here. What writes it is `gallery-rating-draft.ts`, which loads with the stars.

/** The films marked, not written yet: a Nota or "seen". */
export type PendingDraft = Readonly<Record<string, number | 'seen'>>

/** A film whose stars may open. */
export type RatedFilm = {
  readonly id: string
  readonly title: string
  readonly year?: number | null
  readonly seen?: number | 'seen' | null
  readonly kind?: 'film' | 'show'
}

/** Her Notas in the shared draft, by film; none when the Dono rates for
 * someone else, or before the page is on. */
function useSharedRatings(person: string, shared: boolean) {
  const stored = useSyncExternalStore(
    subscribeDraft,
    () => (shared ? storedDraft(person) : null),
    () => null,
  )
  const ratings: Record<string, number> = {}
  for (const [id, entry] of Object.entries(parseDraft(stored).ratings))
    ratings[id] = entry.rating
  return ratings
}

/** The marks of `person`: her own (`shared`), or those of the Pessoa she
 * rates for. */
export function useGalleryRatingMarks(person: string, shared: boolean) {
  const ratings = useSharedRatings(person, shared)
  const [local, setLocal] = useState<PendingDraft>({})
  const [open, setOpen] = useState<RatedFilm | null>(null)
  const draft: PendingDraft = { ...ratings, ...local }
  return { person, shared, draft, local, setLocal, open, setOpen }
}

export type GalleryRatingMarks = ReturnType<typeof useGalleryRatingMarks>
