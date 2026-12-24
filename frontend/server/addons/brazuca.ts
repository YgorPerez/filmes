// Brazuca Torrents, dubbed films and series, at `FILMES_BRAZUCA_URL`.
// Without it, it is off.
import { configuredAddon } from './stremio'

export default configuredAddon(
  'brazuca',
  'FILMES_BRAZUCA_URL',
  process.env.FILMES_BRAZUCA_URL,
)
