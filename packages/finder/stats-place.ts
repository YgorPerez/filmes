import { createContext, use, useEffect, useSyncExternalStore } from 'react'
import type { Filters } from './discovery'
import type { StatsScope } from './stats-page'
import type { PagedList, StatsVisit, VisitPage } from './stats-visit'

// Where a piece of the Estatísticas of the phone and the TV stands (#3195): her visit, what the page counts and what a
// poster and "Ver na Galeria" open.

export interface StatsPlace {
  readonly visit: StatsVisit
  readonly scope: StatsScope
  readonly tv: boolean
  readonly openTitle?: (id: string) => void
  /** Opens Explorar with these filters. */
  readonly explore?: (filters: Filters) => void
}

const Place = createContext<StatsPlace | null>(null)
export const StatsPlaceProvider = Place.Provider

export function useStatsPlace(): StatsPlace {
  const place = use(Place)
  if (!place) throw new Error('No Estatísticas here')
  return place
}

export function useVisit<Page extends VisitPage>(visit: StatsVisit<Page>) {
  return useSyncExternalStore(visit.subscribe, visit.get, visit.get)
}

/** What she chose in `part`, and how she chooses. */
export function usePick(part: string) {
  const { visit } = useStatsPlace()
  const { picks } = useVisit(visit)
  return [
    picks[part],
    (value: string) => {
      visit.pick(part, value)
    },
  ] as const
}

/** How long the remote rests on a bar before its titles are read: walking past one asks for nothing. */
const REST = 200

/** A list as it comes, its first page asked for here. */
export function useList<T>(list: PagedList<T>, wait = false) {
  const state = useSyncExternalStore(list.subscribe, list.get, list.get)
  useEffect(() => {
    if (!wait) {
      void list.start()
      return
    }
    const timer = setTimeout(() => void list.start(), REST)
    return () => {
      clearTimeout(timer)
    }
  }, [list, wait])
  return state
}

/** A Button by which she may leave the page or a list: back, the TV's remote stands on it. */
export function useWayBack(name: string) {
  const { visit, tv } = useStatsPlace()
  const { left } = useVisit(visit)
  const here = left === name
  return {
    hasTVPreferredFocus: tv && here,
    onFocus: () => {
      if (here) visit.leaveAt(null)
    },
  }
}
