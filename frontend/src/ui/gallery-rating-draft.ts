import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { GALLERY_RATING } from './gallery-query'
import { useBeforeUnload, useLeaveQuestion } from './mutation-submit'
import {
  loadDraft,
  parseDraft,
  saveDraft,
  sending,
  settle,
  storedDraft,
  subscribeDraft,
  withoutRating,
  withRating,
} from './rating-draft'

// What waits for Pronto in Explorar (#569), over her own grid (#3174) or on the page where she rates for another
// Pessoa: the film whose stars are open, and what the draft holds. Her own Notas wait in the one draft of the browser
// (`rating-draft.ts`, #923); a "Vi sem nota", and all of another Pessoa's, only here.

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

/** `draft` less the marks `gone` has as they are. */
const without = (draft: PendingDraft, gone: PendingDraft): PendingDraft =>
  Object.fromEntries(
    Object.entries(draft).filter(([film, value]) => gone[film] !== value),
  )

/** The draft of `person`: her own (`shared`), or that of the Pessoa she
 * rates for. An app link to another page asks first while something waits
 * (#968), and so does one that `leaves`; a filter, or turning Dar notas off,
 * stays and keeps it. */
export function useGalleryRatingDraft(
  person: string,
  shared: boolean,
  leaves: (search: Record<string, unknown>) => boolean,
) {
  const onUnsaved = useLeaveQuestion(GALLERY_RATING.leave, leaves)
  const ratings = useSharedRatings(person, shared)
  const [local, setLocal] = useState<PendingDraft>({})
  const [open, setOpen] = useState<RatedFilm | null>(null)
  const sent = useRef(false)
  const mark = (film: RatedFilm, value: number | 'seen' | null) => {
    const next = { ...local }
    if (shared && typeof value === 'number') {
      const drafted = { ...film, year: film.year ?? null }
      saveDraft(person, withRating(loadDraft(person), drafted, value))
      delete next[film.id]
    } else {
      if (shared) saveDraft(person, withoutRating(loadDraft(person), film.id))
      if (value === null) delete next[film.id]
      else next[film.id] = value
    }
    setLocal(next)
    setOpen(null)
    // What is left to save, told as it changes: her shared Notas (as just
    // saved) and the rest kept here.
    const kept = shared ? Object.keys(loadDraft(person).ratings).length : 0
    onUnsaved(kept + Object.keys(next).length > 0)
  }
  const send = () => {
    sent.current = true
    if (shared) saveDraft(person, sending(loadDraft(person)))
    onUnsaved(false)
  }
  /** Pronto's answer: `gone`, once written, leaves the draft, and a mark
   * made since stays; refused, all of it stays. */
  const answered = (gone: PendingDraft, written: boolean) => {
    sent.current = false
    if (shared) saveDraft(person, settle(loadDraft(person), written))
    if (written) setLocal((now) => without(now, gone))
  }
  const draft: PendingDraft = { ...ratings, ...local }
  const unsaved = Object.keys(draft).length > 0
  useBeforeUnload(unsaved, sent)
  useEffect(() => {
    onUnsaved(unsaved && !sent.current)
  }, [onUnsaved, unsaved])
  const given = Object.values(draft).filter((v) => v !== 'seen').length
  return { draft, given, open, setOpen, mark, send, answered }
}

export type GalleryRatingDraft = ReturnType<typeof useGalleryRatingDraft>
