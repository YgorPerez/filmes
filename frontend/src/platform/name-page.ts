// The name page (#474): what `/nome/<id>` shows, from the engine's
// `namePage`, with the logged-in Dono's marks on each film.

import { namePage, type Engine, type NamePage } from '@filmes/engine'
import { appEngine, logEngineError } from './engine'
import type { Owner } from './owners'

/** The page of name `id` for `viewer`; `unknown` when the Catálogo does
 * not have it, null when the engine failed (logged). */
export async function namePageFor(
  run: Engine['run'],
  id: string,
  viewer: string,
): Promise<NamePage | 'unknown' | null> {
  const outcome = await run(namePage({ id, viewer }), { owner: viewer })
  if (outcome.exitCode === 0) return outcome.output
  if (outcome.output.error.code === 'unknown_target') return 'unknown'
  logEngineError(outcome)
  return null
}

/** The page for the app: the process's engine, the logged-in Dono. */
export const appNamePage = (id: string, owner: Owner) =>
  namePageFor(appEngine().run, id, owner.person)
