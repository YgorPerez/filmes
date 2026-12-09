// The film page (#472): what `/filme/<id>` shows, from the engine's
// `filmPage`, with the logged-in Dono's own Fatos and Nota prevista (nobody
// logged in reads the Catálogo's part alone, #1175), and
// "Amigos que viram" (`friendsWatched`, #600), and Onde assistir
// (`watchProviders`, #990).

import {
  filmPage,
  friendsWatched,
  watchProviders,
  type Engine,
  type FilmPage,
  type FriendsWatched,
  type WatchProviders,
} from '@filmes/engine'
import { appEngine, logEngineError } from './engine'
import type { Owner } from './owners'

/** The page of film `id` for `viewer`, or the Catálogo's part alone
 * without one (#1175); `unknown` when the Catálogo does not have it, null
 * when the engine failed (logged). */
export async function filmPageFor(
  run: Engine['run'],
  id: string,
  viewer: string | null,
): Promise<FilmPage | 'unknown' | null> {
  const outcome =
    viewer === null
      ? await run(filmPage({ id }))
      : await run(filmPage({ id, viewer }), { owner: viewer })
  if (outcome.exitCode === 0) return outcome.output
  if (outcome.output.error.code === 'unknown_target') return 'unknown'
  logEngineError(outcome)
  return null
}

/** The page for the app: the process's engine, the logged-in Dono or
 * nobody. */
export const appFilmPage = (id: string, owner: Owner | null) =>
  filmPageFor(appEngine().run, id, owner?.person ?? null)

/** What the Pessoas `viewer` follows left public about film `id`; null
 * when the engine failed (logged). */
export async function friendsWatchedFor(
  run: Engine['run'],
  id: string,
  viewer: string,
): Promise<FriendsWatched | null> {
  const outcome = await run(friendsWatched({ film: id, viewer }))
  if (outcome.exitCode === 0) return outcome.output
  logEngineError(outcome)
  return null
}

/** "Amigos que viram" for the app: the process's engine, the logged-in
 * Dono. */
export const appFriendsWatched = (id: string, owner: Owner) =>
  friendsWatchedFor(appEngine().run, id, owner.person)

/** Where to watch film `id` in Brazil (#990); null when TMDB did not
 * answer, does not know the film, or the engine failed (logged). */
export async function watchProvidersFor(
  run: Engine['run'],
  id: string,
): Promise<WatchProviders | null> {
  const outcome = await run(watchProviders({ film: id }))
  if (outcome.exitCode === 0) return outcome.output.watchProviders
  if (outcome.output.error.code !== 'unknown_target') logEngineError(outcome)
  return null
}

/** Onde assistir for the app: the process's engine. */
export const appWatchProviders = (id: string) =>
  watchProvidersFor(appEngine().run, id)
