// The group stats page (#623, map #586): the names of the Pessoas asked,
// the engine's `groupStats` of all time as the Dono looking sees it, and
// the posters of the films it lists. Server only.

import {
  filmCovers,
  groupStats,
  readPeople,
  type Engine,
  type GroupStats,
  type GroupStatsRequest,
} from '@filmes/engine'
import { appEngine, logEngineError } from './engine'
import { groupReviewYears } from './group-year-in-review'

export interface GroupStatsPage {
  /** In the order asked, each once. */
  readonly people: ReadonlyArray<{
    readonly slug: string
    readonly name: string
  }>
  readonly stats: GroupStats
  /** Each film's poster, or null, by IMDb id. */
  readonly covers: Readonly<Record<string, string | null>>
  /** The years of the group's Retrospectivas on offer to the viewer
   * (#625): none when she is not in the group. */
  readonly reviewYears: readonly number[]
}

/** The films whose posters the page shows. */
const shown = (stats: GroupStats): string[] => [
  ...new Set([
    ...stats.chosen.map((c) => c.film),
    ...stats.mostSwapped.map((s) => s.film),
  ]),
]

/** The stats of `people` as `viewer` sees them: `'unknown'` when a name
 * is no one's or none is given, null when the engine cannot run here. */
export async function groupStatsPage(
  engine: Engine,
  people: ReadonlyArray<string>,
  viewer: string,
): Promise<GroupStatsPage | 'unknown' | null> {
  if (people.length === 0) return 'unknown'
  return groupStatsView(engine, { people }, viewer)
}

/** The stats of a group or of a Casa (#626) as `viewer` sees them, with
 * names and posters: `'unknown'` when the Pessoa or the Casa is no one's
 * to her, null when the engine cannot run here. */
export async function groupStatsView(
  engine: Engine,
  request: GroupStatsRequest,
  viewer: string,
): Promise<GroupStatsPage | 'unknown' | null> {
  const stats = await engine.run(groupStats(request), { owner: viewer })
  if (stats.exitCode !== 0) {
    const { code } = stats.output.error
    if (code === 'unknown_person' || code === 'unknown_household')
      return 'unknown'
    logEngineError(stats)
    return null
  }
  const [listed, covers, reviewYears] = await Promise.all([
    engine.run(readPeople),
    engine.run(filmCovers({ films: shown(stats.output) })),
    groupReviewYears(engine, { people: stats.output.people }, viewer),
  ])
  const names = new Map(
    listed.exitCode === 0 ? listed.output.map((p) => [p.slug, p.name]) : [],
  )
  return {
    people: stats.output.people.map((slug) => ({
      slug,
      name: names.get(slug) ?? slug,
    })),
    stats: stats.output,
    covers: covers.exitCode === 0 ? covers.output : {},
    reviewYears,
  }
}

/** The page for the app, on the process's engine. */
export const appGroupStatsPage = (
  people: ReadonlyArray<string>,
  viewer: string,
) => groupStatsPage(appEngine(), people, viewer)
