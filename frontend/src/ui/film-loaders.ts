import type { ContentNotes, PredictionBreakdown } from '@filmes/engine'
import { createContext, useContext } from 'react'

// How a page hands the Notas de conteúdo's loader (#639) to the pieces deep in it (the film sheet), apart from the
// pieces themselves.

/** How a screen loads a film's notes: null when it may not, or failed. */
export type LoadContentNotes = (film: string) => Promise<ContentNotes | null>

/** The page's loader; none, no section. */
export const ContentNotesLoader = createContext<LoadContentNotes | null>(null)

/** The loader the page gave, or null. */
export const useContentNotesLoader = () => useContext(ContentNotesLoader)

// How a page hands the loader of a Nota prevista's breakdown (#651) to the "previsto" line deep in it (the Cartaz's
// card, the film sheet). No loader, as in the MCP Apps view, and the line only says the number.

/** A Pessoa's breakdown on a film: null when it may not, or failed. */
export type LoadPredictionBreakdown = (
  person: string,
  film: string,
) => Promise<PredictionBreakdown | null>

/** The page's loader; none, no panel. */
export const PredictionBreakdownLoader =
  createContext<LoadPredictionBreakdown | null>(null)
