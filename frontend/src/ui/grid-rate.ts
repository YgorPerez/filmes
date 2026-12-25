import { createContext, use, type MouseEvent, type ReactNode } from 'react'
import { createStore, type StoreApi } from 'zustand/vanilla'
import { useStore } from 'zustand/react'
import { plainClick } from './plain-click'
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

/** The marks of one page and one Pessoa. */
export const createMarks = () => createStore(() => NO_MARKS)

/** Of whoever has no Dar notas: never written. */
const NO_STORE = createMarks()

export type GridRateState = {
  readonly on: boolean
  /** The address of the other state. */
  readonly href: string
  readonly toggle: () => void
  readonly marks: StoreApi<RateMarks>
  /** The stars and the Pronto bar, at the foot of the list. */
  readonly foot: ReactNode
}

export const GridRate = createContext<GridRateState | null>(null)

/** The link of a title under Dar notas: `onClick` opens its stars while it
 * is on; off, `otherwise`, or the link itself. */
export function useRateTap(film: RatedFilm, otherwise?: () => void) {
  const rate = use(GridRate)
  const marks = rate?.marks ?? NO_STORE
  const mark = useStore(marks, (s) => s.local[film.id] ?? s.ratings[film.id])
  const written = useStore(marks, (s) => s.written[film.id] ?? null)
  const open = useStore(marks, (s) => s.open?.id === film.id)
  const go = rate?.on ? () => marks.setState({ open: film }) : otherwise
  return {
    mark,
    written,
    open,
    link: {
      'aria-expanded': rate?.on ? open : undefined,
      onClick:
        go &&
        ((event: MouseEvent<HTMLAnchorElement>) => {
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
