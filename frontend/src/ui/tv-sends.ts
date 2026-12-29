import { createContext } from 'react'
import type { BrowserLink } from './browser-link'
import type { Accepted, Sent } from './sending'

/** Assistir na TV (#4023), as the pieces of a title's page have it. */
type Sends = {
  /** The Casa with a TV open. */
  offered?: string
  /** The Casa waiting for the sender and remote to load. */
  pending?: string
  /** Without `accepted`, `remote` is what comes of it. */
  send: (title: Sent, accepted?: Accepted) => void
  /** The TV that has an episode of the page, for `show-on-tv.tsx`. */
  remote?: BrowserLink
  setRemote: (connection?: BrowserLink) => void
}
export const TvSends = createContext<Sends | undefined>(undefined)
