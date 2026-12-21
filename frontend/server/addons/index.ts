// The Stremio addons source resolution asks, all at once: one file each.
// Their streams are merged by infoHash and ranked (`../sources.ts`). Each
// addon's address comes from the environment, which the deploy writes from
// its secrets; one without it is off, and the log says so at start.
import brazuca from './brazuca'
import comet from './comet'
import mediafusion from './mediafusion'
import type { Addon } from './stremio'
import torrentio from './torrentio'

export const addons: readonly Addon[] = [
  torrentio,
  brazuca,
  mediafusion,
  comet,
].filter((addon) => addon !== undefined)
