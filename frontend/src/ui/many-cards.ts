import { createContext } from 'react'

/** What the card of an episode is told by the list it is in. */
export const ManyCards = createContext<{
  /** One of the many of a long Temporada (#3474), which the browser skips
   * while they are off screen. */
  many: boolean
  /** They are laid out all the same, for now. */
  whole?: boolean
  /** The episode whose card is kept out of sight: it plays, and the list is
   * open elsewhere. */
  away?: string
}>({ many: false })
