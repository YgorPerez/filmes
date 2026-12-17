import { playbackPositions, type Engine } from '@filmes/engine'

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
      point.fraction && (!shown || shown.has(id)) ? [[id, point.fraction]] : [],
    ),
  )
}
