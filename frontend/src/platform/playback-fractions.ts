import { playbackPositions, type Engine } from '@filmes/engine'

/** How far she got in each title a poster shows, by id: the engine's `fraction`, which it gives only strictly between
 * 0 and 1 and never for a title she removed from Continuar assistindo. Among `films` when given. */
export async function playbackFractions(
  engine: Engine,
  owner: string,
  films?: readonly string[],
): Promise<Record<string, number>> {
  const result = await engine.run(playbackPositions(), { owner })
  if (result.exitCode !== 0) return {}
  const shown = films && new Set(films)
  return Object.fromEntries(
    Object.entries(result.output).flatMap(([id, point]) =>
      point.fraction !== undefined && (!shown || shown.has(id))
        ? [[id, point.fraction]]
        : [],
    ),
  )
}
