// What a page gives the "Queremos ver" pills (#502,
// `household-list-toggle.tsx`): the Cartaz's lists for its cards, and the
// Link da Sessão's list for its film sheet.
import { createContext } from 'react'
import type { WantedList } from '#/platform/household-list-wanted'

/** The link's fields a Presente's post carries. */
export type ListLink = {
  readonly session: string
  readonly token: string
  readonly person: string
}

/** The lists the Cartaz's cards toggle, and the Cartaz's page to come back
 * to: the app gives it to the Dono's Cartaz; the MCP Apps view has none. */
export const CardWanted = createContext<{
  readonly lists: readonly WantedList[]
  readonly back: string
} | null>(null)

/** The list the Link da Sessão's film sheet toggles, for the Presente of
 * the Session's Casa who looks: the votar page gives it. */
export const SheetWanted = createContext<{
  readonly list: WantedList
  readonly link: ListLink
  readonly back: string
} | null>(null)

/** The Cartaz is a form: its cards' pills post by the forms after it. */
export const InReplyForm = createContext(false)
