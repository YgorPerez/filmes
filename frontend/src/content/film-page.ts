import { createServerFn } from '@tanstack/react-start'
import { filmParam } from './catalog-search'
import { ownerMiddleware, requireOwner, pathSlug } from './owner'
import { sessionLinkSearch } from './session-link-address'
import { getRequest } from '@tanstack/react-start/server'
import { readPushAlert } from './operations'
import { listsPage } from './paths'

// A film's Notas de conteúdo (#639), loaded when its section opens: for a
// logged-in Dono, or with the Link da Sessão the page was opened by.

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
    const { appContentNotes } = await import('#/platform/content-notes')
    return appContentNotes(data.film, {
      owner: context.owner !== null,
      link: data.link.sessao ? data.link : null,
    })
  })

/** The loader of a page under the Link da Sessão: its key goes along. */
export const linkContentNotes =
  (link: { sessao?: string; chave?: string; presente?: string }) =>
  (film: string) =>
    readContentNotes({ data: { ...link, filme: film } })

// The posters of a Catálogo search's results (#924): the result row asks
// for them once the films are on screen, so the search itself never waits
// on TMDB.

/** How many films one call asks for: a search's list shows fewer. */
const MAX_FILMS = 12

/** The ids of `value` that are IMDb film ids, each once, at most
 * `MAX_FILMS`. */
const coverIds = (value: unknown): readonly string[] =>
  Array.isArray(value)
    ? [
        ...new Set(
          value.filter(
            (id): id is string => typeof id === 'string' && /^tt\d+$/.test(id),
          ),
        ),
      ].slice(0, MAX_FILMS)
    : []

/** The posters of some films, for a logged-in Dono. */
export const readSearchCovers = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .validator((value: unknown) => coverIds(value))
  .handler(async ({ context, data }) => {
    requireOwner(context.owner)
    if (data.length === 0) return {}
    const { appSearchCovers } = await import('#/platform/film-covers')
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
export const readTitleFrame = (owner: { admin: boolean } | null) =>
  Promise.all([
    owner?.admin ? readPushAlert() : null,
    typeof window === 'undefined' ? readSiteOrigin() : window.location.origin,
  ])

/** What `/filme/<id>` shows (`filmPage`), with the logged-in Dono's own
 * part; with no Dono, the Catálogo's part alone (#1175): the engine reads
 * nothing of any Pessoa without a viewer. */
export const readFilmPage = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .validator(pathSlug)
  .handler(async ({ context, data }) => {
    const { appFilmPage } = await import('#/platform/film-page')
    return appFilmPage(data, context.owner)
  })

/** "Amigos que viram" on `/filme/<id>` (#600), for the logged-in Dono;
 * null with nobody logged in, who follows no one (#1175). */
export const readFriendsWatched = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .validator(pathSlug)
  .handler(async ({ context, data }) => {
    if (context.owner === null) return null
    const { appFriendsWatched } = await import('#/platform/film-page')
    return appFriendsWatched(data, context.owner)
  })

/** "Onde assistir" on `/filme/<id>` (#990): the Catálogo's, so open to
 * anyone (#1175). */
export const readWatchProviders = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .validator(pathSlug)
  .handler(async ({ data }) => {
    const { appWatchProviders } = await import('#/platform/film-page')
    return appWatchProviders(data)
  })

/** "Em N Listas" and "Nos Favoritos de" on `/filme/<id>` (#1174), as the
 * logged-in Pessoa may see them. */
export const readFilmSocial = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .validator(pathSlug)
  .handler(async ({ context, data }) => {
    const { appFilmSocial } = await import('#/platform/film-page')
    return appFilmSocial(data, context.owner?.person ?? null)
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

// How a Nota prevista came about (#651), loaded when its name on the
// "previsto" line opens the panel: for a logged-in Dono, or with the Link
// da Sessão the page was opened by, for the Presente it names.

const SLUG = /^[a-z0-9-]{1,80}$/

/** The breakdown (`appPredictionBreakdown`), or null. */
const readPredictionBreakdown = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .validator((value: unknown) => {
    const search = (value ?? {}) as Record<string, unknown>
    const film = filmParam(search.filme)
    const person = search.pessoa
    if (film === undefined) throw new Error('film required')
    if (typeof person !== 'string' || !SLUG.test(person))
      throw new Error('person required')
    return { film, person, link: sessionLinkSearch(search) }
  })
  .handler(async ({ context, data }) => {
    const { appPredictionBreakdown } =
      await import('#/platform/prediction-breakdown')
    return appPredictionBreakdown(data.person, data.film, {
      owner: context.owner !== null,
      link: data.link.sessao ? data.link : null,
    })
  })

/** The loader of a Dono's page. */
export const ownerPredictionBreakdown = (person: string, film: string) =>
  readPredictionBreakdown({ data: { pessoa: person, filme: film } })

/** The loader of a page under the Link da Sessão: its key goes along. */
export const linkPredictionBreakdown =
  (link: { sessao?: string; chave?: string; presente?: string }) =>
  (person: string, film: string) =>
    readPredictionBreakdown({ data: { ...link, pessoa: person, filme: film } })
