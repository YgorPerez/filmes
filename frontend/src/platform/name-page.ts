// The name page (#474): what `/nome/<id>` shows, from the engine's
// `namePage`, with the logged-in Dono's marks on each film, and the
// posters of the films its shelves show (#1368).

import {
  filmCovers,
  namePage,
  type Engine,
  type NamePage,
} from '@filmes/engine'
import { shelfFilmIds } from '#/content/name-shelves'
import { appEngine, logEngineError } from './engine'
import type { Owner } from './owners'

/** The page of name `id` for `viewer`, or the Catálogo's part alone
 * without one (#1633); `unknown` when the Catálogo does not have it, null
 * when the engine failed (logged). */
export async function namePageFor(
  run: Engine['run'],
  id: string,
  viewer: string | null,
): Promise<NamePage | 'unknown' | null> {
  const outcome =
    viewer === null
      ? await run(namePage({ id }))
      : await run(namePage({ id, viewer }), { owner: viewer })
  if (outcome.exitCode === 0) return outcome.output
  if (outcome.output.error.code === 'unknown_target') return 'unknown'
  logEngineError(outcome)
  return null
}

/** What the screen gets: the page, or null, and the shelves' posters by
 * film id (none where TMDB has none). */
export interface NameRead {
  readonly page: NamePage | null
  readonly covers: Readonly<Record<string, string | null>>
}

/** The page and its shelves' posters; `unknown` as `namePageFor`. */
export async function nameReadFor(
  run: Engine['run'],
  id: string,
  viewer: string | null,
): Promise<NameRead | 'unknown'> {
  const page = await namePageFor(run, id, viewer)
  if (page === 'unknown') return page
  if (page === null) return { page, covers: {} }
  const covers = await run(filmCovers({ films: shelfFilmIds(page) }))
  return { page, covers: covers.exitCode === 0 ? covers.output : {} }
}

/** The page for the app: the process's engine, the logged-in Dono or
 * nobody. */
export const appNamePage = (id: string, owner: Owner | null) =>
  nameReadFor(appEngine().run, id, owner?.person ?? null)
