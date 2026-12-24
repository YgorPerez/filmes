// Torrentio at `FILMES_TORRENTIO_URL`: the address with its configuration
// path (providers, language, quality filter). Without it, it is off.
import { configuredAddon } from './stremio'

export default configuredAddon(
  'torrentio',
  'FILMES_TORRENTIO_URL',
  process.env.FILMES_TORRENTIO_URL,
)
