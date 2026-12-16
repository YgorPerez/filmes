// The Stremio addons source resolution asks, all at once: one file each.
// Their streams are merged by infoHash and ranked (`../sources.ts`).
import brazuca from './brazuca'
import mediafusion from './mediafusion'
import type { Addon } from './stremio'
import torrentio from './torrentio'

export const addons: readonly Addon[] = [torrentio, brazuca, mediafusion]
