import type {
  ProfileSwitchCommand,
  ShowHistoryCommand,
} from '#/content/social-inputs'
import {
  type Result,
  authorize,
  identity,
  isResult,
  destination,
} from './form-post'
// The Perfil (#594, map #459): what `/u/<handle>` shows anyone, through
// the Visibilidade of the engine (`publicProfile`, `listsOf`), and the
// switch on Meu gosto that opens or closes hers (`setProfilePublic`). A
// closed Perfil, a Pessoa without her own Conta and an unknown handle are
// the same 404. Server only.

import {
  filmCovers,
  historyDay,
  historyWatch,
  listsOf,
  publicProfile,
  setProfilePublic,
  setShowHistory,
  type Engine,
  type FavoriteJson,
  type FilmListJson,
  type HistoryDay,
  type HistoryItem,
  type PublicProfile,
  type ViewAs,
} from '@filmes/engine'
import { ACCOUNT_PAGE } from '#/content/my-taste-tabs'
import type { ProfileNotice } from '#/content/profile'
import { appEngine, logEngineError } from './engine'
import type { Owner } from './owners'

/** Her Perfil as `viewer` sees it; `'unknown'` where she has none for him,
 * null when the engine cannot run (logged). */
async function profileOf(
  engine: Engine,
  handle: string,
  viewer: string | null,
  as: ViewAs = 'self',
): Promise<PublicProfile | 'unknown' | null> {
  const profile = await engine.run(publicProfile({ handle, viewer, as }))
  if (profile.exitCode === 0) return profile.output
  if (profile.output.error.code === 'not_found') return 'unknown'
  logEngineError(profile)
  return null
}

/** What `/u/<handle>` shows: the Perfil and her Listas (#596); her
 * Histórico comes on its own (`historyPage`). */
export type ProfilePage = {
  profile: PublicProfile
  lists: readonly FilmListJson[]
  /** Her Favoritos (#1174), each with its poster. */
  favorites: readonly ProfileFavorite[]
  /** Only on her own Perfil seen as a follower (#1683): `open`, or
   * `closed` when no one else sees it (closed or Oculto), and then the
   * page holds her name and nothing of hers. */
  asFollower?: 'open' | 'closed'
}

/** A Favorito on the Perfil: the film and its poster, null where TMDB has
 * none. */
export type ProfileFavorite = FavoriteJson & { readonly poster: string | null }

/** Her Favoritos with their posters; without them when TMDB fails. */
async function favoritesOf(
  engine: Engine,
  favorites: readonly FavoriteJson[],
): Promise<ProfileFavorite[]> {
  if (favorites.length === 0) return []
  const covers = await engine.run(
    filmCovers({ films: favorites.map((f) => f.film) }),
  )
  const posters = covers.exitCode === 0 ? covers.output : {}
  return favorites.map((f) => ({ ...f, poster: posters[f.film] ?? null }))
}

/** The Perfil at `handle` as `viewer` sees it; `'unknown'` where she has
 * none for him, null when the engine cannot run. With `as: 'follower'`
 * (#1683), her own Perfil as one of her followers sees it: when they see
 * none, the page says so with her name and nothing of hers. */
export async function profilePage(
  engine: Engine,
  handle: string,
  viewer: string | null,
  as: ViewAs = 'self',
): Promise<ProfilePage | 'unknown' | null> {
  const profile = await profileOf(engine, handle, viewer, as)
  if (as === 'follower' && profile === 'unknown')
    return closedToFollowers(engine, handle, viewer)
  if (profile === null || profile === 'unknown') return profile
  const [lists, favorites] = await Promise.all([
    engine.run(listsOf({ handle, viewer, as })),
    favoritesOf(engine, profile.favorites),
  ])
  if (lists.exitCode !== 0) {
    logEngineError(lists)
    return null
  }
  return {
    profile,
    lists: lists.output.lists,
    favorites,
    ...(as === 'follower' && { asFollower: 'open' as const }),
  }
}

/** Her own Perfil that no follower sees (closed, or Oculto): her name and
 * nothing of hers; `'unknown'` when she has none even to herself. */
async function closedToFollowers(
  engine: Engine,
  handle: string,
  viewer: string | null,
): Promise<ProfilePage | 'unknown' | null> {
  const profile = await profileOf(engine, handle, viewer)
  if (profile === null || profile === 'unknown') return profile
  return {
    profile: {
      ...profile,
      counts: {
        lists: 0,
        followers: 0,
        following: 0,
        watched: 0,
        history: 0,
      },
      favorites: [],
    },
    lists: [],
    favorites: [],
    asFollower: 'closed',
  }
}

/** `/u/<handle>/historico/<id>` (#602, #1743): one watch of her
 * Histórico, by its id or the id of the Diário entry it was (#1744); its
 * Curtidas and comments come from `readReactions`. */
export type HistoryWatchPage = {
  kind: 'watch'
  author: { readonly handle: string; readonly name: string }
  watch: HistoryItem
  /** The film's poster, null where TMDB has none (#1039). */
  cover: string | null
}

/** Her watch `id` as `viewer` sees it; `'unknown'` where he cannot, null
 * when the engine cannot run. */
export async function historyWatchPage(
  engine: Engine,
  handle: string,
  id: string,
  viewer: string | null,
): Promise<HistoryWatchPage | 'unknown' | null> {
  const watch = await engine.run(historyWatch({ person: handle, id, viewer }))
  if (watch.exitCode !== 0) {
    if (watch.output.error.code === 'not_found') return 'unknown'
    logEngineError(watch)
    return null
  }
  const profile = await profileOf(engine, handle, viewer)
  if (profile === null || profile === 'unknown') return profile
  const covers = await engine.run(filmCovers({ films: [watch.output.film] }))
  return {
    kind: 'watch',
    author: { handle, name: profile.name },
    watch: watch.output,
    cover:
      covers.exitCode === 0 ? (covers.output[watch.output.film] ?? null) : null,
  }
}

/** One import day of her Histórico (#1747): its films; its Curtidas and
 * comments come from `readReactions`. */
export type HistoryDayPage = {
  kind: 'day'
  author: { readonly handle: string; readonly name: string }
  day: HistoryDay
}

/** Her import day `id` as `viewer` sees it; `'unknown'` where he cannot,
 * null when the engine cannot run. */
export async function historyDayPage(
  engine: Engine,
  handle: string,
  id: string,
  viewer: string | null,
): Promise<HistoryDayPage | 'unknown' | null> {
  const day = await engine.run(historyDay({ person: handle, id, viewer }))
  if (day.exitCode !== 0) {
    if (day.output.error.code === 'not_found') return 'unknown'
    logEngineError(day)
    return null
  }
  const profile = await profileOf(engine, handle, viewer)
  if (profile === null || profile === 'unknown') return profile
  return {
    kind: 'day',
    author: { handle, name: profile.name },
    day: day.output,
  }
}

/** Her Perfil as Meu gosto's switch shows it; null while she has no Conta
 * (a Dono from before the sign-up), who has no Perfil to open. */
export async function profileSwitch(
  engine: Engine,
  owner: Owner,
): Promise<{
  handle: string
  public: boolean
  /** "Mostrar meu Histórico no Perfil" (#1743). */
  showHistory: boolean
} | null> {
  const outcome = await engine.run(
    publicProfile({ handle: owner.person, viewer: owner.person }),
    { owner: owner.person },
  )
  if (outcome.exitCode !== 0) return null
  return {
    handle: outcome.output.handle,
    public: outcome.output.public,
    showHistory: outcome.output.showHistory ?? true,
  }
}

const back = (notice: ProfileNotice) =>
  destination(`${ACCOUNT_PAGE}?perfil=${notice}#perfil`)

/** The switch's POST: `publico=sim` opens her Perfil, `publico=nao` closes
 * it. Only her own: the engine refuses anyone else's. */
export async function profileAction(
  request: ProfileSwitchCommand,
  owner: Owner | null,
  engine: Engine,
  origin: string | undefined,
): Promise<Result> {
  const poster = authorize(request, owner, origin)
  if (isResult(poster)) return poster
  const value = request.data.publicProfile
  if (value !== 'sim' && value !== 'nao') return back('falha')
  const outcome = await engine.run(
    setProfilePublic({
      person: poster.person,
      public: value === 'sim',
      author: { name: poster.name, email: poster.email },
    }),
    { owner: poster.person },
  )
  if (outcome.exitCode !== 0) {
    logEngineError(outcome)
    return back('falha')
  }
  return back(value === 'sim' ? 'aberto' : 'fechado')
}

/** The watched switch's POST (#1681): `mostrar=sim` shows her followers
 * everything she watched, `mostrar=nao` keeps it to the Listas. Only her own: the engine refuses anyone else's. */
export async function showHistoryAction(
  request: ShowHistoryCommand,
  owner: Owner | null,
  engine: Engine,
  origin: string | undefined,
): Promise<Result> {
  const poster = authorize(request, owner, origin)
  if (isResult(poster)) return poster
  const value = request.data.show
  if (value !== 'sim' && value !== 'nao') return back('falha')
  const outcome = await engine.run(
    setShowHistory({
      person: poster.person,
      show: value === 'sim',
      author: { name: poster.name, email: poster.email },
    }),
    { owner: poster.person },
  )
  if (outcome.exitCode !== 0) {
    logEngineError(outcome)
    return back('falha')
  }
  return back(value === 'sim' ? 'mostra' : 'esconde')
}

/** The watched switch's route for the app. */
export const serveShowHistory = async (request: ShowHistoryCommand) => {
  const { owner, origin } = await identity(request.http)
  return showHistoryAction(request, owner, appEngine(), origin)
}

/** The switch's route for the app. */
export const serveProfileSwitch = async (request: ProfileSwitchCommand) => {
  const { owner, origin } = await identity(request.http)
  return profileAction(request, owner, appEngine(), origin)
}

/** `/u/<handle>` for the app, as the logged-in Pessoa sees it. */
export const appProfilePage = (
  handle: string,
  viewer: string | null,
  as: ViewAs = 'self',
) => profilePage(appEngine(), handle, viewer, as)

/** `/u/<handle>/historico/<id>` for the app. */
export const appHistoryWatchPage = (
  handle: string,
  id: string,
  viewer: string | null,
) => historyWatchPage(appEngine(), handle, id, viewer)

/** `historyDayPage` for the app. */
export const appHistoryDayPage = (
  handle: string,
  id: string,
  viewer: string | null,
) => historyDayPage(appEngine(), handle, id, viewer)

/** Meu gosto's switch for the app. */
export const appProfileSwitch = (owner: Owner) =>
  profileSwitch(appEngine(), owner)
