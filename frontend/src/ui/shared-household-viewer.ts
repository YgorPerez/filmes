import { createContext } from 'react'
import type {
  SharedHouseholdAsk,
  SharedSelection,
} from '#/content/shared-household'

// Who chooses on `/perfis`, among those who watch.

export function activeViewer(selected?: SharedSelection | null) {
  return selected?.viewers.find((p) => p.person === selected.chooser)
}

/** Whose Notas Explorar's grid gives, and the page's address they repeat.
 * `createWebDiscovery` draws the grid itself, with only its films. */
export const GridRating = createContext<{
  chooser?: { person: string; name: string }
  ask?: SharedHouseholdAsk
  /** Dar notas, the header's button (#2970), over the grid's taps. */
  rating?: boolean
  setRating?: (on: boolean) => void
}>({})
