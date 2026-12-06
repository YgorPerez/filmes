// The preview of an Ajuste on the Pessoa page (#544): her solo top 10 now
// and with the level she is about to save. Server only. The app's
// (`appAdjustmentPreview`) is in `people.ts`, whose module already has the
// engine: `engine.ts` is at fallow's coupling limit.

import {
  previewAdjustment,
  type AdjustmentPreview,
  type Engine,
  type Level,
  type Link,
} from '@filmes/engine'

/** The two lists; null when the engine cannot answer (the form saves
 * without them). */
export async function adjustmentPreview(
  run: Engine['run'],
  person: string,
  link: Link,
  level: Level,
): Promise<AdjustmentPreview | null> {
  const outcome = await run(previewAdjustment({ person, link, level }))
  if (outcome.exitCode === 0) return outcome.output
  const { code, message } = outcome.output.error
  console.error(`engine: ${code}: ${message}`)
  return null
}
