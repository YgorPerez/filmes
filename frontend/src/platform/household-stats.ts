// A Casa's Estatísticas (#626, map #586): the engine's `groupStats` of the
// Casa, all time, as the Dono looking sees it, with names and posters as
// on the group's page (#623). Server only.

import type { Engine } from '@filmes/engine'
import { appEngine } from './engine'
import { groupStatsView, type GroupStatsPage } from './group-stats'

/** The stats of Casa `household` as `viewer` sees them; null when the
 * engine cannot run here or the Casa is not one she is in. */
export async function householdStats(
  engine: Engine,
  household: string,
  viewer: string,
): Promise<GroupStatsPage | null> {
  const view = await groupStatsView(engine, { household }, viewer)
  return view === 'unknown' ? null : view
}

/** The stats for the app, on the process's engine. */
export const appHouseholdStats = (household: string, viewer: string) =>
  householdStats(appEngine(), household, viewer)
