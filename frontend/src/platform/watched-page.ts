// The page of a film she watched (#1682, map #1676), `/u/<handle>/viu/<film>`:
// the mark as the engine gives it (`watchedMark`: her Nota, the Sessão
// nights, through the Visibilidade) and the film's poster. Its Curtidas and
// comments come from `readReactions`, as the Diário entry's do. Server only.

import {
  filmCovers,
  watchedMark,
  type Engine,
  type WatchedMarkPage,
} from '@filmes/engine'
import { appEngine, logEngineError } from './engine'

export type WatchedPage = {
  readonly mark: WatchedMarkPage
  /** The film's poster, null where TMDB has none. */
  readonly cover: string | null
}

/** Her mark of `film` as `viewer` sees it; `'unknown'` where he cannot (a
 * closed Perfil, the switch off, a film not in her Já viu), null when the
 * engine cannot run. */
export async function watchedPage(
  engine: Engine,
  handle: string,
  film: string,
  viewer: string | null,
): Promise<WatchedPage | 'unknown' | null> {
  const mark = await engine.run(watchedMark({ handle, film, viewer }))
  if (mark.exitCode !== 0) {
    if (mark.output.error.code === 'not_found') return 'unknown'
    logEngineError(mark)
    return null
  }
  const covers = await engine.run(filmCovers({ films: [film] }))
  return {
    mark: mark.output,
    cover: covers.exitCode === 0 ? (covers.output[film] ?? null) : null,
  }
}

/** `/u/<handle>/viu/<film>` for the app. */
export const appWatchedPage = (
  handle: string,
  film: string,
  viewer: string | null,
) => watchedPage(appEngine(), handle, film, viewer)
