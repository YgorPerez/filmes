// The kind of the Cartaz on screen (#804), for the words deep in its cards:
// a show Sessão says série where a film Session says filme.
import { createContext, useContext } from 'react'
import type { TitleKind } from './billboard.copy'

export const BillboardKind = createContext<TitleKind>('film')

/** The kind of the Cartaz around: films unless it is a show Sessão. */
export const useTitleKind = () => useContext(BillboardKind)
