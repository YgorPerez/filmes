import { useEffect, useState } from 'react'
import { createStore } from 'zustand/vanilla'
import { openStorage } from './open-storage'
import { draftKey } from './rating-draft-key'

// The rating screen's draft (#144): the Notas the Dono gave and the films she passed over, kept in the browser (one
// key per Dono) until Pronto writes them. `sent` holds the films of the Pronto on its way: once the screen hears they
// were written, they leave the draft; refused, they stay. `history` is the order she rated or passed over the films
// still in the draft, so "Voltar ao anterior" undoes the last one (#274). Dar notas and the Galeria's rating mode,
// when the Dono rates for herself, keep their Notas in this one draft (#923): a Nota given on one is pending on the
// other, and either Pronto writes it.

/** A film with its Nota, as the draft lists it. */
type DraftRating = {
  title: string
  year: number | null
  rating: number
}

export type Draft = {
  ratings: Record<string, DraftRating>
  skipped: string[]
  sent: string[]
  history: string[]
}

const emptyDraft = (): Draft => ({
  ratings: {},
  skipped: [],
  sent: [],
  history: [],
})

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const ids = (value: unknown): string[] =>
  Array.isArray(value)
    ? value.filter((id): id is string => typeof id === 'string')
    : []

function ratingFrom(value: unknown): DraftRating | null {
  if (!isRecord(value)) return null
  const rating = Number(value.rating)
  if (!Number.isInteger(rating) || rating < 1 || rating > 10) return null
  if (typeof value.title !== 'string') return null
  const year = typeof value.year === 'number' ? value.year : null
  return { title: value.title, year, rating }
}

/** Reads a stored draft, keeping only what a draft holds. */
export function parseDraft(text: string | null): Draft {
  try {
    const value: unknown = text === null ? null : JSON.parse(text)
    if (!isRecord(value)) return emptyDraft()
    const ratings: Record<string, DraftRating> = {}
    if (isRecord(value.ratings))
      for (const [id, entry] of Object.entries(value.ratings)) {
        const rating = ratingFrom(entry)
        if (rating && /^tt\d+$/.test(id)) ratings[id] = rating
      }
    return {
      ratings,
      skipped: ids(value.skipped),
      sent: ids(value.sent),
      history: ids(value.history),
    }
  } catch {
    return emptyDraft()
  }
}

const loadDraft = (person: string): Draft =>
  parseDraft(openStorage()?.getItem(draftKey(person)) ?? null)

/** The draft of `person`, one store for each page that shows it (on the
 * server, one per request): empty in the server's drawing and the browser's
 * first, then the one kept. Each change is kept at once, and one of another
 * tab comes in. */
export function useDraftStore(person: string) {
  const [store] = useState(() => {
    const draft = createStore(emptyDraft)
    draft.setState(loadDraft(person), true)
    draft.subscribe((next) =>
      openStorage()?.setItem(draftKey(person), JSON.stringify(next)),
    )
    return draft
  })
  useEffect(() => {
    const read = () => store.setState(loadDraft(person), true)
    window.addEventListener('storage', read)
    return () => window.removeEventListener('storage', read)
  }, [store, person])
  return store
}
