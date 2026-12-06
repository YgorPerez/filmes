// The Estatísticas page of a Pessoa (#620, map #586): her name and the
// engine's `personStats` of all time. Server only.

import {
  personStats,
  resolvePerson,
  type Engine,
  yearsInReview,
  type PersonStats,
} from '@filmes/engine'
import { appEngine, logEngineError } from './engine'

export interface StatsPage {
  readonly name: string
  readonly stats: PersonStats
  /** The years of her Retrospectivas on offer, the latest first (#624). */
  readonly reviewYears: ReadonlyArray<number>
}

/** Her page, `'unknown'` when no Pessoa has that name, or null when the
 * engine cannot run here. */
export async function statsPage(
  engine: Engine,
  person: string,
): Promise<StatsPage | 'unknown' | null> {
  const [who, stats, years] = await Promise.all([
    engine.run(resolvePerson(person)),
    engine.run(personStats({ person, period: 'all' })),
    engine.run(yearsInReview({ person })),
  ])
  if (who.exitCode !== 0) {
    if (who.output.error.code === 'unknown_person') return 'unknown'
    logEngineError(who)
    return null
  }
  if (stats.exitCode !== 0) {
    logEngineError(stats)
    return null
  }
  return {
    name: who.output.name,
    stats: stats.output,
    reviewYears: years.exitCode === 0 ? years.output : [],
  }
}

/** Her page for the app, on the process's engine. */
export const appStatsPage = (person: string) => statsPage(appEngine(), person)
