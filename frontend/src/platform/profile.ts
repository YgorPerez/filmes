import type {
  ProfileSwitchCommand,
  ShowWatchedCommand,
} from '#/content/social-inputs'
import {
  type Result,
  authorize,
  identity,
  isResult,
  destination,
} from './form-post'
// The Perfil (#594, map #459): what `/u/<handle>` shows anyone, through
// the Visibilidade of the engine (`publicProfile`, `diaryList`), and the
// switch on Meu gosto that opens or closes hers (`setProfilePublic`). A
// closed Perfil, a Pessoa without her own Conta and an unknown handle are
// the same 404. Server only.

import {
  DIARY_PAGE_SIZE,
  diaryEntry,
  diaryList,
  filmCovers,
  listsOf,
  profileWatched,
  publicProfile,
  setProfilePublic,
  setShowWatched,
  socialCounts,
  type DiaryEntryJson,
  type DiaryList,
  type Engine,
  type FavoriteJson,
  type FilmListJson,
  type Outcome,
  type PublicProfile,
  type ViewAs,
} from '@filmes/engine'
import { ACCOUNT_PAGE } from '#/content/my-taste-tabs'
import type { ProfileNotice } from '#/content/profile'
import { appEngine, logEngineError } from './engine'
import { watchedCards, type WatchedCard } from './feed'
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

/** What `/u/<handle>` shows: the Perfil, a page of the Diário, with how
 * many pages there are, and her Listas (#596). */
export type ProfilePage = {
  profile: PublicProfile
  diary: DiaryList & {
    pages: number
    /** The Curtidas and comments of each public entry on the page, by id
     * (#602). */
    counts: Readonly<Record<string, EntryCounts>>
  }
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

/** How many Curtidas and comments an entry has, as the viewer sees them. */
export type EntryCounts = { readonly hearts: number; readonly comments: number }

/** The counts of the page's public entries; none when the engine cannot
 * give them (logged), as the page still shows the entries. */
async function countsOf(
  engine: Engine,
  entries: readonly DiaryEntryJson[],
  viewer: string | null,
): Promise<Record<string, EntryCounts>> {
  const ids = entries.filter((e) => e.visibility === 'public').map((e) => e.id)
  if (ids.length === 0) return {}
  const outcome = await engine.run(
    socialCounts({ targets: ids.map((id) => `diary:${id}`), viewer }),
  )
  if (outcome.exitCode !== 0) {
    logEngineError(outcome)
    return {}
  }
  return Object.fromEntries(
    outcome.output.map((c) => [
      c.target.slice('diary:'.length),
      { hearts: c.hearts, comments: c.comments },
    ]),
  )
}

/** A page of her Diário as `viewer` sees it, with how many pages there
 * are and the counts of each public entry (#895: the pages after the
 * first, as the Perfil scrolls). */
export type ProfileDiaryPage = { diary: ProfilePage['diary'] }

/** Her Diário's page as `diaryList` gave it, with how many pages there
 * are and the counts of its public entries; null when the engine could not
 * read it (logged). */
async function diaryOf(
  engine: Engine,
  diary: Outcome<DiaryList>,
  viewer: string | null,
  pageSize: number,
): Promise<ProfilePage['diary'] | null> {
  if (diary.exitCode !== 0) {
    logEngineError(diary)
    return null
  }
  return {
    ...diary.output,
    pages: Math.max(1, Math.ceil(diary.output.total / pageSize)),
    counts: await countsOf(engine, diary.output.entries, viewer),
  }
}

/** The Perfil at `handle` as `viewer` sees it; `'unknown'` where she has
 * none for him, null when the engine cannot run. With `as: 'follower'`
 * (#1683), her own Perfil as one of her followers sees it: when they see
 * none, the page says so with her name and nothing of hers. */
export async function profilePage(
  engine: Engine,
  handle: string,
  viewer: string | null,
  page: number,
  pageSize = DIARY_PAGE_SIZE,
  as: ViewAs = 'self',
): Promise<ProfilePage | 'unknown' | null> {
  const profile = await profileOf(engine, handle, viewer, as)
  if (as === 'follower' && profile === 'unknown')
    return closedToFollowers(engine, handle, viewer)
  if (profile === null || profile === 'unknown') return profile
  const [read, lists, favorites] = await Promise.all([
    engine.run(diaryList({ handle, viewer, as, page, pageSize })),
    engine.run(listsOf({ handle, viewer, as })),
    favoritesOf(engine, profile.favorites),
  ])
  if (read.exitCode !== 0) {
    logEngineError(read)
    return null
  }
  if (lists.exitCode !== 0) {
    logEngineError(lists)
    return null
  }
  const diary = await diaryOf(engine, read, viewer, pageSize)
  return diary === null
    ? null
    : {
        profile,
        diary,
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
      counts: { diary: 0, lists: 0, followers: 0, following: 0, watched: 0 },
      favorites: [],
    },
    diary: { handle, page: 1, total: 0, entries: [], pages: 1, counts: {} },
    lists: [],
    favorites: [],
    asFollower: 'closed',
  }
}

/** Page `page` of the Diário of the Perfil at `handle`, without the rest
 * of the Perfil; `'unknown'` where she has none for him, null when the
 * engine cannot run. */
export async function profileDiaryPage(
  engine: Engine,
  handle: string,
  viewer: string | null,
  page: number,
  pageSize = DIARY_PAGE_SIZE,
  as: ViewAs = 'self',
): Promise<ProfileDiaryPage | 'unknown' | null> {
  const profile = await profileOf(engine, handle, viewer, as)
  if (profile === null || profile === 'unknown') return profile
  const read = await engine.run(
    diaryList({ handle, viewer, as, page, pageSize }),
  )
  const diary = await diaryOf(engine, read, viewer, pageSize)
  return diary === null ? null : { diary }
}

/** `/u/<handle>/diario/<id>` (#602): one entry of her Diário; its
 * Curtidas and comments come from `readReactions`. */
export type DiaryEntryPage = {
  author: { readonly handle: string; readonly name: string }
  entry: DiaryEntryJson
  /** The film's poster, null where TMDB has none (#1039). */
  cover: string | null
}

/** Her entry `id` as `viewer` sees it; `'unknown'` where he cannot, or it
 * is not hers, null when the engine cannot run. */
export async function diaryEntryPage(
  engine: Engine,
  handle: string,
  id: string,
  viewer: string | null,
): Promise<DiaryEntryPage | 'unknown' | null> {
  const entry = await engine.run(diaryEntry({ id, viewer }))
  if (entry.exitCode !== 0) {
    if (entry.output.error.code === 'not_found') return 'unknown'
    logEngineError(entry)
    return null
  }
  if (entry.output.author !== handle) return 'unknown'
  const profile = await profileOf(engine, handle, viewer)
  if (profile === null || profile === 'unknown') return profile
  const covers = await engine.run(filmCovers({ films: [entry.output.film] }))
  return {
    author: { handle, name: profile.name },
    entry: entry.output,
    cover:
      covers.exitCode === 0 ? (covers.output[entry.output.film] ?? null) : null,
  }
}

/** A page of her Perfil's "Já viu" (#1681): the films with their posters
 * and counts, how many there are and the cursor of the next page. */
export type ProfileWatchedScreenPage = {
  films: readonly WatchedCard[]
  total: number
  next: string | null
}

/** A page of the "Já viu" of the Perfil at `handle` after `after`, as
 * `viewer` sees it: the same for her and her followers, since a private
 * Diário entry is never in it; `'unknown'` where she has no Perfil for
 * him, null when the engine cannot run (logged). */
export async function profileWatchedPage(
  engine: Engine,
  handle: string,
  viewer: string | null,
  after?: string,
): Promise<ProfileWatchedScreenPage | 'unknown' | null> {
  const page = await engine.run(
    profileWatched({ handle, viewer, ...(after !== undefined && { after }) }),
  )
  if (page.exitCode !== 0) {
    if (page.output.error.code === 'not_found') return 'unknown'
    logEngineError(page)
    return null
  }
  const [films] = await watchedCards(
    engine,
    [{ handle, films: page.output.films }],
    viewer,
  )
  return {
    films: films ?? [],
    total: page.output.total,
    next: page.output.next,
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
  /** Whether her followers see everything she watched (#1681). */
  showWatched: boolean
} | null> {
  const outcome = await engine.run(
    publicProfile({ handle: owner.person, viewer: owner.person }),
    { owner: owner.person },
  )
  if (outcome.exitCode !== 0) return null
  return {
    handle: outcome.output.handle,
    public: outcome.output.public,
    showWatched: outcome.output.showWatched ?? true,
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
 * everything she watched, `mostrar=nao` keeps it to the Diário and the
 * Listas. Only her own: the engine refuses anyone else's. */
export async function showWatchedAction(
  request: ShowWatchedCommand,
  owner: Owner | null,
  engine: Engine,
  origin: string | undefined,
): Promise<Result> {
  const poster = authorize(request, owner, origin)
  if (isResult(poster)) return poster
  const value = request.data.show
  if (value !== 'sim' && value !== 'nao') return back('falha')
  const outcome = await engine.run(
    setShowWatched({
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
export const serveShowWatched = async (request: ShowWatchedCommand) => {
  const { owner, origin } = await identity(request.http)
  return showWatchedAction(request, owner, appEngine(), origin)
}

/** "Já viu" for the app. */
export const appProfileWatchedPage = (
  handle: string,
  viewer: string | null,
  after?: string,
) => profileWatchedPage(appEngine(), handle, viewer, after)

/** The switch's route for the app. */
export const serveProfileSwitch = async (request: ProfileSwitchCommand) => {
  const { owner, origin } = await identity(request.http)
  return profileAction(request, owner, appEngine(), origin)
}

/** `/u/<handle>` for the app, as the logged-in Pessoa sees it. */
export const appProfilePage = (
  handle: string,
  viewer: string | null,
  page: number,
  as: ViewAs = 'self',
) => profilePage(appEngine(), handle, viewer, page, DIARY_PAGE_SIZE, as)

/** A page of the Perfil's Diário for the app. */
export const appProfileDiaryPage = (
  handle: string,
  viewer: string | null,
  page: number,
  as: ViewAs = 'self',
) => profileDiaryPage(appEngine(), handle, viewer, page, DIARY_PAGE_SIZE, as)

/** `/u/<handle>/diario/<id>` for the app. */
export const appDiaryEntryPage = (
  handle: string,
  id: string,
  viewer: string | null,
) => diaryEntryPage(appEngine(), handle, id, viewer)

/** Meu gosto's switch for the app. */
export const appProfileSwitch = (owner: Owner) =>
  profileSwitch(appEngine(), owner)
