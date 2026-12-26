// Comet on the VPS (#1933), with Prowlarr's indexers behind it, at
// `FILMES_COMET_URL` (`http://filmes-comet:8000/` in the deploy). Only the
// app reaches it, over a Docker network. Without the variable, as in tests
// and on a laptop, the addon is off. Comet runs one worker: a title
// it has not seen makes it ask every indexer, which takes from 10 s up, and
// a burst of new titles queues behind it. Resolution waits for it only a
// few seconds and goes on without it; Comet finishes the search anyway, so
// the next play of the title has its torrents in a few milliseconds. It is
// ours alone, so its listings are asked for before a play too (`../prewarm.ts`).
import { configuredAddon } from './stremio'

/** How long resolution waits for Comet, in milliseconds. */
const COMET_TIMEOUT = 4000

/** The addon at `base`, or none when the address is missing or is not an
 * http(s) address ending in `/`. */
export function cometAt(base: string | undefined, timeout = COMET_TIMEOUT) {
  return configuredAddon('comet', 'FILMES_COMET_URL', base, {
    timeout,
    warm: true,
  })
}

export default cometAt(process.env.FILMES_COMET_URL)
