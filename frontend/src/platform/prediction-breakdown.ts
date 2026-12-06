// How a Nota prevista came about (#651), for the panel its line opens on
// the Cartaz and in the film sheet. Server only. A Dono may ask for any
// Pessoa, as her Cartaz shows everyone's; the Link da Sessão only for the
// Presente it names, as its sheet shows her own.

import {
  predictionBreakdown,
  type Engine,
  type PredictionBreakdown,
} from '@filmes/engine'
import { appEngine, logEngineError } from './engine'
import type { NotesAsker } from './content-notes'
import { serverEnv } from './server-env'
import { linkAttendee } from './session-link'

const mayAsk = async (
  engine: Engine,
  person: string,
  { owner, link, database }: NotesAsker,
) =>
  owner ||
  (link !== null && (await linkAttendee(link, engine, database)) === person)

/** The breakdown, or null: the asker may not, or the engine refused (a
 * film out of the Catálogo). */
export async function breakdownFor(
  engine: Engine,
  person: string,
  film: string,
  asker: NotesAsker,
): Promise<PredictionBreakdown | null> {
  if (!(await mayAsk(engine, person, asker))) return null
  const outcome = await engine.run(predictionBreakdown({ person, film }))
  if (outcome.exitCode === 0) return outcome.output
  logEngineError(outcome)
  return null
}

/** `breakdownFor`, for the app. */
export const appPredictionBreakdown = (
  person: string,
  film: string,
  asker: Omit<NotesAsker, 'database'>,
) =>
  breakdownFor(appEngine(), person, film, {
    ...asker,
    database: serverEnv().AUTH_DATABASE_PATH,
  })
