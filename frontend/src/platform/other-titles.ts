import { otherTitles, type Engine } from '@filmes/engine'
import type { Log } from './title-page'

/** The names of title `id` in other countries (#3815), for the section that
 * asks when it comes near; `unknown` out of the Catálogo, null when the engine
 * failed (logged). Server only. */
export async function titlesElsewhere(engine: Engine, id: string, log: Log) {
  const outcome = await engine.run(otherTitles({ film: id }))
  if (outcome.exitCode === 0) return outcome.output.titles
  if (outcome.output.error.code === 'unknown_target') return 'unknown'
  log(outcome)
  return null
}
