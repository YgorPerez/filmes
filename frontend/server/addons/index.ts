// The Stremio addons source resolution asks, all at once: one file each.
// Their streams are merged by infoHash and ranked (`../sources.ts`). Each
// addon's address comes from the environment, which the deploy writes from
// its secrets; one without it is off, and the log says so at start. The
// addons of `FILMES_ADDONS` come after these (`configured.ts`).
import brazuca from './brazuca'
import comet from './comet'
import { withConfigured } from './configured'
import mediafusion from './mediafusion'
import type { Addon } from './stremio'
import torrentio from './torrentio'

const builtins = [torrentio, brazuca, mediafusion, comet]
export const disabled = builtins.filter((addon) => !addon).length

export const addons: readonly Addon[] = withConfigured(
  builtins.filter((addon) => addon !== undefined),
  process.env.FILMES_ADDONS,
)
