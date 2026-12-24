import {
  createContext,
  use,
  type Dispatch,
  type MouseEvent,
  type ReactNode,
  type SetStateAction,
} from 'react'
import { rateHref } from '#/content/explore-search'

// Dar notas as a state of the grid (#3174): the chip in Explorar's header turns it on and off, and while it is on a
// tap on a title opens its stars in place of the title. The list under it is never read again for it. The route sets
// it over Explorar's three lists (the Catálogo, Lançamentos and Chegou); a visitor has none. Only what the posters
// read is here: the stars, the Pronto bar and what they write (`RateFoot`) load once she rates or has Notas waiting,
// for Explorar's own navigation to stay within its network budget.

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

/** What the posters say and which stars are open. */
export type RateMarks = {
  readonly open: RatedFilm | null
  /** Her Notas in the one draft of the browser (`rating-draft.ts`, #923). */
  readonly ratings: PendingDraft
  /** What waits for Pronto on this page alone: a "Vi sem nota", and all of
   * another Pessoa's. */
  readonly local: PendingDraft
  /** What Pronto wrote since the page opened, for a list that does not say
   * her Notas (Chegou). */
  readonly written: PendingDraft
}

export const NO_MARKS: RateMarks = {
  open: null,
  ratings: {},
  local: {},
  written: {},
}

export type SetRateMarks = Dispatch<SetStateAction<RateMarks>>

export type GridRateState = {
  readonly on: boolean
  /** The address of the other state. */
  readonly href: string
  readonly toggle: () => void
  readonly marks: RateMarks
  readonly setMarks: SetRateMarks
  /** The stars and the Pronto bar, at the foot of the list. */
  readonly foot: ReactNode
}

export const GridRate = createContext<GridRateState | null>(null)

/** A plain click, which the page answers in place; one that asks for a new
 * tab or window (a modifier key, the middle button) is the link's. */
export const plainClick = (event: MouseEvent) =>
  event.button === 0 &&
  !event.metaKey &&
  !event.ctrlKey &&
  !event.shiftKey &&
  !event.altKey

/** The link of a title under Dar notas: `onClick` opens its stars while it
 * is on; off, `otherwise`, or the link itself. */
export function useRateTap(film: RatedFilm, otherwise?: () => void) {
  const rate = use(GridRate)
  const { open: chosen, ratings, local, written } = rate?.marks ?? NO_MARKS
  const go = rate?.on
    ? () => rate.setMarks((marks) => ({ ...marks, open: film }))
    : otherwise
  const open = chosen?.id === film.id
  return {
    mark: local[film.id] ?? ratings[film.id],
    written: written[film.id],
    open,
    link: {
      'aria-expanded': rate?.on ? open : undefined,
      onClick:
        go &&
        ((event: MouseEvent) => {
          if (!plainClick(event)) return
          event.preventDefault()
          go()
        }),
    },
  }
}

/** The address of another list of Explorar, which keeps Dar notas on. */
export function useRateKept() {
  const on = use(GridRate)?.on
  return (href: string) => (on ? rateHref(href) : href)
}
