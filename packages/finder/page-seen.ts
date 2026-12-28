import { createContext } from 'react'

/** Whether she sees the page a piece stands on (#4518): the phone keeps the
 * ones under it mounted, and the TV has only the one she sees. */
export const PageSeen = createContext(true)
