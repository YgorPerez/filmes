import { useState } from 'react'
import type { FeedbackPage } from '#/platform/sessions'

// The film chosen on Contar como foi, as `tell-film.tsx` draws it and the form reads it (#2958).

/** "Não vimos nada", as the form posts it. */
export const NOTHING = 'nada'

/** Every film the Session showed: the current shelf, then the ones that
 * left it in a redo (#272). */
export const shelfOf = (page: FeedbackPage) => [
  ...page.recommendation,
  ...page.earlier,
]

export type FilmPick = {
  /** A film's id, `NOTHING`, or none yet. */
  choice: string | undefined
  /** The posters show: nothing chosen, or Trocar. */
  picking: boolean
  choose: (value: string, title?: string) => void
  change: () => void
  /** A film was chosen since the page opened. */
  touched: boolean
  /** The title of a film the search found, off the shelf. */
  found: string | undefined
}

/** The film chosen on the form, from `first`. */
export function useFilmPick(first: string | undefined): FilmPick {
  const [choice, setChoice] = useState(first)
  const [picking, setPicking] = useState(first === undefined)
  const [touched, setTouched] = useState(false)
  const [found, setFound] = useState<string>()
  return {
    choice,
    picking,
    touched,
    found,
    choose(value, title) {
      setChoice(value)
      setFound(title)
      setPicking(false)
      setTouched(true)
    },
    change: () => setPicking(true),
  }
}
