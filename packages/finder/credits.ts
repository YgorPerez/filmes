import { createContext } from 'react'
import type { CreditVisit } from './title-page'

/** Opens the page of a name of the title (#4518); none where a name is only
 * text. `returned`, the one she is back from, takes the TV's focus. */
export const Credits = createContext<{
  choose: (visit: CreditVisit) => void
  returned?: CreditVisit
} | null>(null)
