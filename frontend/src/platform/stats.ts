// The Estatísticas page of a Pessoa (#620, map #586): her name and the
// engine's `personStats` of all time. Server only.

import {
  compareStats,
  personStats,
  resolvePerson,
  type CompareStats,
  type Engine,
  type PersonStats,
} from '@filmes/engine'
import { appEngine, logEngineError } from './engine'

export interface StatsPage {
  readonly name: string
  readonly stats: PersonStats
}

/** Her page, `'unknown'` when no Pessoa has that name, or null when the
 * engine cannot run here. */
export async function statsPage(
  engine: Engine,
  person: string,
): Promise<StatsPage | 'unknown' | null> {
  const [who, stats] = await Promise.all([
    engine.run(resolvePerson(person)),
    engine.run(personStats({ person, period: 'all' })),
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
  return { name: who.output.name, stats: stats.output }
}

/** Her page for the app, on the process's engine. */
export const appStatsPage = (person: string) => statsPage(appEngine(), person)

/** The comparison of two Pessoas (#622), `'unknown'` when either has no
 * Pessoa or both are one, or null when the engine cannot run here. */
export async function comparePage(
  engine: Engine,
  a: string,
  b: string,
): Promise<CompareStats | 'unknown' | null> {
  const outcome = await engine.run(compareStats({ a, b }))
  if (outcome.exitCode === 0) return outcome.output
  const { code } = outcome.output.error
  if (code === 'unknown_person' || code === 'invalid_usage') return 'unknown'
  logEngineError(outcome)
  return null
}

/** The comparison for the app, on the process's engine. */
export const appComparePage = (a: string, b: string) =>
  comparePage(appEngine(), a, b)
