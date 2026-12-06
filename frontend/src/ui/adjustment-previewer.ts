import type { AdjustmentPreview } from '@filmes/engine'
import { createContext } from 'react'

/** Asks the engine for the preview of one level; null when it cannot
 * answer. */
export type PreviewAdjustment = (
  link: AdjustmentPreview['link'],
  level: AdjustmentPreview['level'],
) => Promise<AdjustmentPreview | null>

/** The page's way to ask for a preview of an Ajuste (#544); without one
 * (before the JavaScript, a story), a tapped level saves at once. */
export const AdjustmentPreviewer = createContext<PreviewAdjustment | undefined>(
  undefined,
)
