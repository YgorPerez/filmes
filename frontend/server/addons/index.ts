// The Stremio addons source resolution asks, all at once: one file each.
// Their streams are merged by infoHash and ranked (`../sources.ts`). Comet
// comes only where the deploy runs it (`comet.ts`).
import brazuca from './brazuca'
import comet from './comet'
import mediafusion from './mediafusion'
import type { Addon } from './stremio'
import torrentio from './torrentio'

export const addons: readonly Addon[] = [
  torrentio,
  brazuca,
  mediafusion,
  ...(comet ? [comet] : []),
]
