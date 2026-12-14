import { createServerFn } from '@tanstack/react-start'
import type { QueryClient } from '@tanstack/react-query'
import { filmParam } from './catalog-search'
import { ownerMiddleware, requireOwner, pathSlug } from './owner'
import { sessionLinkSearch, listsPage } from './paths'
import { getRequest } from '@tanstack/react-start/server'
import { pushAlertQuery, readPushAlert } from './operations'
import { diaryPage } from './person-action'

/** The credits page's sources (`CREDITS`, #292), read on the server so the
 * engine stays out of the browser's bundle. Public: no Dono needed. */
export const readCredits = createServerFn({ method: 'GET' }).handler(async () => {
  const { CREDITS } = await import('@filmes/engine')
  return CREDITS.map(({ source, url, notice }) => ({ source, url, notice }))
})

// A film's Notas de conteúdo (#639), loaded when its section opens: for a logged-in Dono, or with the Link da Sessão
// the page was opened by.

/** The film's notes (`appContentNotes`), or null. */
const readContentNotes = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .validator((value: unknown) => {
    const search = (value ?? {}) as Record<string, unknown>
    const film = filmParam(search.filme)
    if (film === undefined) throw new Error('film required')
    return { film, link: sessionLinkSearch(search) }
  })
  .handler(async ({ context, data }) => {
    const { appContentNotes } = await import('#/platform/film-page')
    return appContentNotes(data.film, {
      owner: context.owner !== null,
      link: data.link.sessao ? data.link : null,
    })
  })

/** The loader of a page under the Link da Sessão: its key goes along. */
export const linkContentNotes = (link: { sessao?: string; chave?: string; presente?: string }) => (film: string) =>
  readContentNotes({ data: { ...link, filme: film } })

// The posters of a Catálogo search's results (#924): the result row asks for them once the films are on screen, so
// the search itself never waits on TMDB.

/** How many films one call asks for: a search's list shows fewer. */
const MAX_FILMS = 12

/** The ids of `value` that are IMDb film ids, each once, at most
 * `MAX_FILMS`. */
const coverIds = (value: unknown): readonly string[] =>
  Array.isArray(value) ? [...new Set(value.filter((id): id is string => typeof id === 'string' && /^tt\d+$/.test(id)))].slice(0, MAX_FILMS) : []

/** The posters of some films, for a logged-in Dono. */
export const readSearchCovers = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .validator((value: unknown) => coverIds(value))
  .handler(async ({ context, data }) => {
    requireOwner(context.owner)
    if (data.length === 0) return {}
    const { appSearchCovers } = await import('#/platform/film-page')
    return appSearchCovers(data)
  })

/** The film's and the series' page keep out of the search engines (#1175):
 * anyone opens them, logged in or not. */
export const TITLE_HEADERS = { 'X-Robots-Tag': 'noindex' }

/** The site's own address, for the page's share link (#1175): the
 * configured origin, else the request's. */
const readSiteOrigin = createServerFn({ method: 'GET' }).handler(async () => {
  const { serverEnv } = await import('#/platform/server-env')
  return serverEnv().APP_ORIGIN ?? new URL(getRequest().url).origin
})

/** What a title's page reads beside the title: the admin's push strip
 * and the site's address, the browser's own once the page is there. */
export const readTitleFrame = (owner: { admin: boolean } | null, queryClient?: QueryClient) =>
  Promise.all([
    owner?.admin ? (queryClient ? queryClient.ensureQueryData(pushAlertQuery) : readPushAlert()) : null,
    typeof window === 'undefined' ? readSiteOrigin() : window.location.origin,
  ])

/** Coalesced title page load for `/filme/<id>`, `/serie/<id>`, and the
 * Galeria's film sheet: runs `appFilmPage`, `appFriendsWatched` (when
 * requested and logged in), `appWatchProviders`, and `appFilmSocial` in
 * parallel in a single RPC. */
export const readTitleBundle = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .validator((data: unknown) => {
    const { id, includeFriends } = (data ?? {}) as {
      id?: unknown
      includeFriends?: unknown
    }
    return {
      id: pathSlug(id),
      includeFriends: includeFriends === true,
    }
  })
  .handler(async ({ context, data }) => {
    const { appFilmPage, appFilmSocial, appFriendsWatched, appWatchProviders } = await import('#/platform/film-page')
    const [page, friends, providers, social] = await Promise.all([
      appFilmPage(data.id, context.owner),
      data.includeFriends && context.owner !== null ? appFriendsWatched(data.id, context.owner) : null,
      appWatchProviders(data.id),
      appFilmSocial(data.id, context.owner?.person ?? null),
    ])
    return { page, friends, providers, social }
  })

/** A page of `/filme/<id>/listas` (#1174): every public Lista with the
 * film that the logged-in Pessoa may see. */
export const readFilmLists = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .validator((data: unknown) => {
    const { id, page } = (data ?? {}) as { id?: unknown; page?: unknown }
    return { id: pathSlug(id), page: listsPage(page) }
  })
  .handler(async ({ context, data }) => {
    const { appFilmLists } = await import('#/platform/film-page')
    return appFilmLists(data.id, context.owner?.person ?? null, data.page)
  })

// How a Nota prevista came about (#651), loaded when its name on the "previsto" line opens the panel: for a logged-in
// Dono, or with the Link da Sessão the page was opened by, for the Presente it names.

const SLUG = /^[a-z0-9-]{1,80}$/

/** The breakdown (`appPredictionBreakdown`), or null. */
const readPredictionBreakdown = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .validator((value: unknown) => {
    const search = (value ?? {}) as Record<string, unknown>
    const film = filmParam(search.filme)
    const person = search.pessoa
    if (film === undefined) throw new Error('film required')
    if (typeof person !== 'string' || !SLUG.test(person)) throw new Error('person required')
    return { film, person, link: sessionLinkSearch(search) }
  })
  .handler(async ({ context, data }) => {
    const { appPredictionBreakdown } = await import('#/platform/film-page')
    return appPredictionBreakdown(data.person, data.film, {
      owner: context.owner !== null,
      link: data.link.sessao ? data.link : null,
    })
  })

/** The loader of a Dono's page. */
export const ownerPredictionBreakdown = (person: string, film: string) => readPredictionBreakdown({ data: { pessoa: person, filme: film } })

/** The loader of a page under the Link da Sessão: its key goes along. */
export const linkPredictionBreakdown = (link: { sessao?: string; chave?: string; presente?: string }) => (person: string, film: string) =>
  readPredictionBreakdown({ data: { ...link, pessoa: person, filme: film } })

/** What `/nome/<id>` shows (`namePage`), with the logged-in Dono's marks;
 * with no Dono, the Catálogo's part alone (#1633): the engine reads
 * nothing of any Pessoa without a viewer. */
export const readNamePage = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .validator(pathSlug)
  .handler(async ({ context, data }) => {
    const { appNamePage } = await import('#/platform/film-page')
    return appNamePage(data, context.owner)
  })

// The read of `/u/<handle>/viu/<film>` (#1682, map #1676). Shared by the page and the server, so nothing here imports
// the engine outside a handler.

const FILM = /^tt\d+$/

/** Her mark of the film as the logged-in Pessoa (or nobody) sees it;
 * `'unknown'` for the 404, null when the engine cannot run. */
export const readWatchedPage = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .validator((data: unknown) => {
    const { handle, film } = (data ?? {}) as {
      handle?: unknown
      film?: unknown
    }
    return {
      handle: pathSlug(handle),
      film: typeof film === 'string' && FILM.test(film) ? film : null,
    }
  })
  .handler(async ({ context, data }) => {
    // No film has an id like that.
    if (data.film === null) return 'unknown' as const
    const { appWatchedPage } = await import('#/platform/operations')
    return appWatchedPage(data.handle, data.film, context.owner?.person ?? null)
  })

// The Chegou page (#1176): `/chegou`, and the next page as it scrolls. Shared by the page and the server, so nothing
// here imports the engine outside a handler.

export const ARRIVALS_PATH = '/chegou'

/** The `next` of the page before, as the engine gave it; anything else is
 * the first page. */
const arrivalsBefore = (value: unknown): string | undefined => (typeof value === 'string' && value !== '' && value.length <= 200 ? value : undefined)

/** A page of what arrived on the Serviços of the logged-in Dono's Casas. */
export const readArrivalsPage = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .validator((data: unknown) => ({
    before: arrivalsBefore((data as { before?: unknown } | null)?.before),
  }))
  .handler(async ({ context, data }) => {
    requireOwner(context.owner)
    const { appArrivalsPage } = await import('#/platform/people')
    return appArrivalsPage(context.owner.person, data.before)
  })

/** What the Diário page (`DIARY_PATH`) lists: the logged-in Dono's
 * entries on one page, newest first (`myDiaryPage`), or null when the
 * engine cannot run. A request with no Dono is refused: the page gate does
 * not protect a server function. */
export const readMyDiary = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .validator((value: unknown) => {
    const { page } = (value ?? {}) as Record<string, unknown>
    return { page: diaryPage(page) ?? 1 }
  })
  .handler(async ({ context, data }) => {
    requireOwner(context.owner)
    const { appMyDiary } = await import('#/platform/lists')
    return appMyDiary(context.owner, data.page)
  })

// The Feed (#599): `/feed`, and "Carregar mais" asking for the next page. Shared by the page and the server, so
// nothing here imports the engine outside a handler.

/** `?antes=` of `/feed`: the `next` of the page before, as the engine gave
 * it; anything else is the first page. */
export const feedBefore = (value: unknown): string | undefined => (typeof value === 'string' && value !== '' ? value : undefined)

/** A page of the logged-in Pessoa's Feed. */
export const readFeedPage = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .validator((data: unknown) => ({
    before: feedBefore((data as { before?: unknown } | null)?.before),
  }))
  .handler(async ({ context, data }) => {
    requireOwner(context.owner)
    const { appFeedPage } = await import('#/platform/lists')
    return appFeedPage(context.owner.person, data.before)
  })

/** The first rows of the logged-in Pessoa's "Também viram" (#1681). */
export const readFeedWatched = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .handler(async ({ context }) => {
    requireOwner(context.owner)
    const { appWatchedRows } = await import('#/platform/lists')
    return appWatchedRows(context.owner.person)
  })

// The Resenhas tab of Amigos (#1680): its first page and each page after, as the list scrolls. Shared by the page and
// the server, so nothing here imports the engine outside a handler.

/** The `next` of the page before, as the engine gave it; anything else is
 * the first page. */
const cursorOf = (value: unknown): string | undefined => (typeof value === 'string' && value !== '' ? value : undefined)

/** A page of the Resenhas the logged-in Pessoa sees. */
export const readWriteupsPage = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .validator((data: unknown) => ({
    cursor: cursorOf((data as { cursor?: unknown } | null)?.cursor),
  }))
  .handler(async ({ context, data }) => {
    requireOwner(context.owner)
    const { appWriteupsPage } = await import('#/platform/lists')
    return appWriteupsPage(context.owner.person, data.cursor)
  })
