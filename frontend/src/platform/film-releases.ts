import { appEngine, logEngineError } from './engine'
import { foreignReleases } from './title-page'

/** When film `id` opens out of Brazil (#3812), for the site; null when it
 * cannot be read. */
export async function appForeignReleases(id: string) {
  const releases = await foreignReleases(appEngine(), id, logEngineError)
  return releases === 'unknown' ? null : releases
}
