import type { ContentNotes } from '@filmes/engine'
import { createContext, useContext } from 'react'

// How a page hands the Notas de conteúdo's loader (#639) to the pieces deep
// in it (the film sheet), apart from the pieces themselves.

/** How a screen loads a film's notes: null when it may not, or failed. */
export type LoadContentNotes = (film: string) => Promise<ContentNotes | null>

/** The page's loader; none, no section. */
export const ContentNotesLoader = createContext<LoadContentNotes | null>(null)

/** The loader the page gave, or null. */
export const useContentNotesLoader = () => useContext(ContentNotesLoader)
