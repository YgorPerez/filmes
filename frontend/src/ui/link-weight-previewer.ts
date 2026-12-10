import type { LinkWeightPreview } from '@filmes/engine'
import { createContext } from 'react'

/** Asks the engine for the preview of one elo at one weight; null when it
 * cannot answer. */
export type PreviewLinkWeight = (
  link: string,
  weight: number,
) => Promise<LinkWeightPreview | null>

/** The page's way to ask for a preview of an elo weight (#544, #1300);
 * without one (before the JavaScript, a story), a changed step waits for
 * Salvar like any other. */
export const LinkWeightPreviewer = createContext<PreviewLinkWeight | undefined>(
  undefined,
)
