import { createContext, use, type MouseEvent, type ReactNode } from 'react'
import { rateHref } from '#/content/explore-search'
import type { SeenMark } from '@filmes/finder/title-card'
import type { RatedFilm } from './gallery-rating-marks'

// Dar notas as a state of the grid (#3174): the chip in Explorar's header turns it on and off, and while it is on a
// tap on a title opens its stars in place of the title. The list under it is never read again for it. `GridRateHost`
// sets it over Explorar's three lists (the Catálogo, Lançamentos and Chegou); a visitor has none.

export type GridRateState = {
  readonly on: boolean
  /** The address of the other state. */
  readonly href: string
  readonly toggle: () => void
  /** What waits for Pronto, by title. */
  readonly draft: Readonly<Record<string, SeenMark>>
  /** What Pronto wrote since the page opened, for a list that does not say
   * her Notas (Chegou). */
  readonly written: Readonly<Record<string, SeenMark>>
  /** The title whose stars are open. */
  readonly open?: string | undefined
  readonly choose: (film: RatedFilm) => void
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
  const go = rate?.on ? () => rate.choose(film) : otherwise
  const open = rate?.open === film.id
  return {
    mark: rate?.draft[film.id],
    written: rate?.written[film.id],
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
