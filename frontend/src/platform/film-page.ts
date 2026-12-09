// The film page (#472): what `/filme/<id>` shows, from the engine's
// `filmPage`, with the logged-in Dono's own Fatos and Nota prevista (nobody
// logged in reads the Catálogo's part alone, #1175), and
// "Amigos que viram" (`friendsWatched`, #600), and Onde assistir
// (`watchProviders`, #990), and the Listas the film is in with who has it
// among the Favoritos (`listsWithFilm`, `favoritedBy`, #1174).

import {
  favoritedBy,
  filmPage,
  friendsWatched,
  listsWithFilm,
  watchProviders,
  type Engine,
  type FavoritedBy,
  type FilmPage,
  type FriendsWatched,
  type ListsWithFilm,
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

/** How many Listas the film page names before "Ver todas" (#1174). */
export const FILM_PAGE_LISTS = 5

/** The public Listas a film is in and who has it among the Favoritos
 * (#1174), as the viewer may see them. */
export type FilmSocial = {
  lists: ListsWithFilm
  favorites: FavoritedBy
}

/** "Em N Listas" and "Nos Favoritos de" of film `id` for `viewer`; null
 * when the engine failed (logged). */
export async function filmSocialFor(
  run: Engine['run'],
  id: string,
  viewer: string | null,
): Promise<FilmSocial | null> {
  const [lists, favorites] = await Promise.all([
    run(listsWithFilm({ film: id, viewer, pageSize: FILM_PAGE_LISTS })),
    run(favoritedBy({ film: id, viewer })),
  ])
  if (lists.exitCode !== 0) {
    logEngineError(lists)
    return null
  }
  if (favorites.exitCode !== 0) {
    logEngineError(favorites)
    return null
  }
  return { lists: lists.output, favorites: favorites.output }
}

/** The film's social block for the app: the process's engine. */
export const appFilmSocial = (id: string, viewer: string | null) =>
  filmSocialFor(appEngine().run, id, viewer)

/** A page of every public Lista with film `id` that `viewer` may see
 * (#1174); `unknown` out of the Catálogo, null when the engine failed
 * (logged). */
export async function filmListsFor(
  run: Engine['run'],
  id: string,
  viewer: string | null,
  page: number,
): Promise<ListsWithFilm | 'unknown' | null> {
  const outcome = await run(listsWithFilm({ film: id, viewer, page }))
  if (outcome.exitCode !== 0) {
    logEngineError(outcome)
    return null
  }
  return outcome.output.title === null ? 'unknown' : outcome.output
}

/** The page of the film's Listas for the app. */
export const appFilmLists = (id: string, viewer: string | null, page: number) =>
  filmListsFor(appEngine().run, id, viewer, page)
