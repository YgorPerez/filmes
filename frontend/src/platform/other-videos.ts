import { otherVideos, type Engine } from '@filmes/engine'
import type { Log } from './title-page'

/** The videos of title `id` besides its trailer (#3838), for the section
 * that asks when it comes near; `unknown` out of the Catálogo, null when the
 * engine failed (logged). Server only. */
export async function videosBesides(engine: Engine, id: string, log: Log) {
  const outcome = await engine.run(otherVideos({ film: id }))
  if (outcome.exitCode === 0) return outcome.output.videos
  if (outcome.output.error.code === 'unknown_target') return 'unknown'
  log(outcome)
  return null
}
