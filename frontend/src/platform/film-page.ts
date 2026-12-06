// The film page (#472): what `/filme/<id>` shows, from the engine's
// `filmPage`, with the logged-in Dono's own Fatos and Nota prevista.

import { filmPage, type Engine, type FilmPage } from '@filmes/engine'
import { appEngine, logEngineError } from './engine'
import type { Owner } from './owners'

/** The page of film `id` for `viewer`; `unknown` when the Catálogo does
 * not have it, null when the engine failed (logged). */
export async function filmPageFor(
  run: Engine['run'],
  id: string,
  viewer: string,
): Promise<FilmPage | 'unknown' | null> {
  const outcome = await run(filmPage({ id, viewer }), { owner: viewer })
  if (outcome.exitCode === 0) return outcome.output
  if (outcome.output.error.code === 'unknown_target') return 'unknown'
  logEngineError(outcome)
  return null
}

/** The page for the app: the process's engine, the logged-in Dono. */
export const appFilmPage = (id: string, owner: Owner) =>
  filmPageFor(appEngine().run, id, owner.person)
