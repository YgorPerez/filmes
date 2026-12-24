import { useEffect, useRef } from 'react'
import { GALLERY_RATING } from './gallery-query'
import type {
  PendingDraft,
  RatedFilm,
  RateMarks,
  SetRateMarks,
} from './grid-rate'
import { useBeforeUnload, useLeaveQuestion } from './mutation-submit'
import { loadDraft, saveDraft, subscribeDraft } from './rating-draft'
import {
  sending,
  settle,
  withoutRating,
  withRating,
} from './rating-draft-edits'

// What writes the marks of `grid-rate.ts`: a Nota, Pronto and its answer, over her own grid (#3174) or on
// the page where she rates for another Pessoa.

/** `draft` less the marks `gone` has as they are. */
const without = (draft: PendingDraft, gone: PendingDraft): PendingDraft =>
  Object.fromEntries(
    Object.entries(draft).filter(([film, value]) => gone[film] !== value),
  )

/** The draft of `person`: her own (`shared`), whose Notas are in the one
 * draft of the browser, or that of the Pessoa she rates for. An app link to another page asks first while something waits
 * (#968), and so does one that `leaves`; a filter, or turning Dar notas off,
 * stays and keeps it. */
export function useGalleryRatingDraft(
  person: string,
  shared: boolean,
  [marks, setMarks]: readonly [RateMarks, SetRateMarks],
  leaves: (search: Record<string, unknown>) => boolean,
) {
  const onUnsaved = useLeaveQuestion(GALLERY_RATING.leave, leaves)
  const { local, open } = marks
  const draft: PendingDraft = { ...marks.ratings, ...local }
  useEffect(() => {
    if (!shared) return
    const read = () => {
      const ratings: Record<string, number> = {}
      for (const [id, entry] of Object.entries(loadDraft(person).ratings))
        ratings[id] = entry.rating
      setMarks((now) => ({ ...now, ratings }))
    }
    read()
    return subscribeDraft(read)
  }, [person, setMarks, shared])
  const setOpen = (film: RatedFilm | null) =>
    setMarks((now) => ({ ...now, open: film }))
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
    setMarks((now) => ({ ...now, local: next, open: null }))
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
    if (written)
      setMarks((now) => ({
        ...now,
        local: without(now.local, gone),
        written: { ...now.written, ...gone },
      }))
  }
  const unsaved = Object.keys(draft).length > 0
  useBeforeUnload(unsaved, sent)
  useEffect(() => {
    onUnsaved(unsaved && !sent.current)
  }, [onUnsaved, unsaved])
  const given = Object.values(draft).filter((v) => v !== 'seen').length
  return { draft, given, open, setOpen, mark, send, answered }
}

export type GalleryRatingDraft = ReturnType<typeof useGalleryRatingDraft>
