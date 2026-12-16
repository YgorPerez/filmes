// The Stremio addons source resolution asks, in order: one file each.
// Comet comes only where the deploy runs it (`comet.ts`).
import comet from './comet'
import type { Addon } from './stremio'
import torrentioLite from './torrentio-lite'

export const addons: readonly Addon[] = [
  torrentioLite,
  ...(comet ? [comet] : []),
]
