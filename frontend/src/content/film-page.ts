import { createServerFn } from '@tanstack/react-start'
import type { QueryClient } from '@tanstack/react-query'
import { kindSides } from '@filmes/finder/kind-choices'
import { toWatchFields } from '@filmes/finder/to-watch'
import { filmParam } from './catalog-search'
import { profileMiddleware, requireOwner, pathSlug } from './owner'
import { sessionLinkSearch, listsPage } from './paths'
import { adminPushAlert } from './push-alert'
import { siteOrigin } from './site-origin'

/** The credits page's sources (`CREDITS`, #292), read on the server so the
 * engine stays out of the browser's bundle. Public: no Dono needed. */
export const readCredits = createServerFn({ method: 'GET' }).handler(
  async () => {
    const { CREDITS } = await import('@filmes/engine')
    return CREDITS.map(({ source, url, notice }) => ({ source, url, notice }))
  },
)

// A film's Notas de conteúdo (#639), loaded when its section opens: for a logged-in Dono, or with the Link da Sessão
// the page was opened by.

/** The film's notes (`appContentNotes`), or null. */
const readContentNotes = createServerFn({ method: 'GET' })
  .middleware([profileMiddleware])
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
export const linkContentNotes =
  (link: { sessao?: string; chave?: string; presente?: string }) =>
  (film: string) =>
    readContentNotes({ data: { ...link, filme: film } })

// The posters of a Catálogo search's results (#924): the result row asks for them once the films are on screen, so
// the search itself never waits on TMDB.

/** How many films one call asks for: a search's list shows fewer. */
const MAX_FILMS = 12

/** The ids of `value` that are IMDb film ids, each once, at most `max`. */
const coverIds = (value: unknown, max: number): readonly string[] =>
  Array.isArray(value)
    ? [
        ...new Set(
          value.filter(
            (id): id is string => typeof id === 'string' && /^tt\d+$/.test(id),
          ),
        ),
      ].slice(0, max)
    : []

/** The posters of some films, for a logged-in Dono. */
export const readSearchCovers = createServerFn({ method: 'GET' })
  .middleware([profileMiddleware])
  .validator((value: unknown) => coverIds(value, MAX_FILMS))
  .handler(async ({ context, data }) => {
    requireOwner(context.owner)
    if (data.length === 0) return {}
    const { appSearchCovers } = await import('#/platform/film-page')
    return appSearchCovers(data)
  })

/** The film's and the series' page keep out of the search engines (#1175):
 * anyone opens them, logged in or not. */
export const TITLE_HEADERS = { 'X-Robots-Tag': 'noindex' }

/** What a title's page reads beside the title: the admin's push strip
 * and the site's address, the browser's own once the page is there. */
export const readTitleFrame = (
  owner: { admin: boolean } | null,
  queryClient?: QueryClient,
) => Promise.all([adminPushAlert(owner, queryClient), siteOrigin()])

/** The title page's read for `/filme/<id>`, `/serie/<id>` and the Galeria's film sheet, in one RPC: the engine's page,
 * where she can play it, and the title page's view model (`appTitleBundle`, #2153), the one the app reads too; with
 * "Amigos que viram" when asked and logged in. */
export const readTitleBundle = createServerFn({ method: 'GET' })
  .middleware([profileMiddleware])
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
    const [{ appTitleBundle }, { titlePreview }] = await Promise.all([
      import('#/platform/film-page'),
      import('#/platform/title-card'),
    ])
    const { page, view } = await appTitleBundle(
      data.id,
      context.owner,
      data.includeFriends && context.owner !== null,
    )
    // The link preview (#1995): the Catálogo's part alone, as a visitor
    // reads it, whoever is logged in.
    const preview =
      page === null || page === 'unknown' ? null : titlePreview(page)
    return { page, view, preview }
  })

/** The titles most like one (#2978), the page's Parecidos: read once the
 * page is up, for whoever reads it, logged in or not. */
export const readSimilarTitles = createServerFn({ method: 'GET' })
  .middleware([profileMiddleware])
  .validator(pathSlug)
  .handler(async ({ context, data }) => {
    const { appSimilarTitles } = await import('#/platform/film-page')
    return appSimilarTitles(data, context.owner?.person ?? null)
  })

/** The link preview of a title (#1995) for `/entrar?voltar=` (`loginBack`):
 * read as a visitor, with no Conta; null out of the Catálogo. */
export const readTitlePreview = createServerFn({ method: 'GET' })
  .validator(pathSlug)
  .handler(async ({ data }) => {
    const { appTitlePreview } = await import('#/platform/title-card')
    const preview = await appTitlePreview(data)
    return preview === 'unknown' ? null : preview
  })

/** A page of `/filme/<id>/listas` (#1174): every public Lista with the
 * film that the logged-in Pessoa may see. */
export const readFilmLists = createServerFn({ method: 'GET' })
  .middleware([profileMiddleware])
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
  .middleware([profileMiddleware])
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
    const { appPredictionBreakdown } = await import('#/platform/film-page')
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

/** What `/nome/<id>` shows (`namePage`), with the logged-in Dono's marks;
 * with no Dono, the Catálogo's part alone (#1633): the engine reads
 * nothing of any Pessoa without a viewer. */
export const readNamePage = createServerFn({ method: 'GET' })
  .middleware([profileMiddleware])
  .validator(pathSlug)
  .handler(async ({ context, data }) => {
    const { appNamePage } = await import('#/platform/film-page')
    return appNamePage(data, context.owner)
  })

/** How many of a name's posters one call asks for. */
export const MAX_NAME_POSTERS = 40

/** The posters of some titles of a name, for whoever looks (#3179). */
export const readNamePosters = createServerFn({ method: 'GET' })
  .validator((data: unknown) => {
    const { id, films } = (data ?? {}) as { id?: unknown; films?: unknown }
    return { id: pathSlug(id), films: coverIds(films, MAX_NAME_POSTERS) }
  })
  .handler(async ({ data }) => {
    const { appNameCovers } = await import('#/platform/film-page')
    return appNameCovers(data.id, data.films)
  })

// The read of `/u/<handle>/viu/<film>` (#1682, map #1676). Shared by the page and the server, so nothing here imports
// the engine outside a handler.

const FILM = /^tt\d+$/

/** Her mark of the film as the logged-in Pessoa (or nobody) sees it;
 * `'unknown'` for the 404, null when the engine cannot run. */
export const readWatchedPage = createServerFn({ method: 'GET' })
  .middleware([profileMiddleware])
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

// Chegou (#1176), a Destaque of Explorar (#2715): the next page as it scrolls. Shared by the page and the server, so
// nothing here imports the engine outside a handler.

/** The `next` of the page before, as the engine gave it; anything else is
 * the first page. */
const arrivalsBefore = (value: unknown): string | undefined =>
  typeof value === 'string' && value !== '' && value.length <= 200
    ? value
    : undefined

/** A page of what arrived on the Serviços of the logged-in Dono's Casas. */
export const readArrivalsPage = createServerFn({ method: 'GET' })
  .middleware([profileMiddleware])
  .validator((data: unknown) => ({
    before: arrivalsBefore((data as { before?: unknown } | null)?.before),
  }))
  .handler(async ({ context, data }) => {
    requireOwner(context.owner)
    const { appArrivalsPage } = await import('#/platform/people')
    return appArrivalsPage(context.owner.person, data.before)
  })

// The Feed (#599): Amigos' Seguindo, and "Carregar mais" asking for the next page. Shared by the page and the server, so
// nothing here imports the engine outside a handler.

/** The Feed's cursor: the `next` of the page before, as the engine gave
 * it; anything else is the first page. */
export const feedBefore = (value: unknown): string | undefined =>
  typeof value === 'string' && value !== '' ? value : undefined

/** A page of the logged-in Pessoa's Feed. */
export const readFeedPage = createServerFn({ method: 'GET' })
  .middleware([profileMiddleware])
  .validator((data: unknown) => ({
    before: feedBefore((data as { before?: unknown } | null)?.before),
  }))
  .handler(async ({ context, data }) => {
    requireOwner(context.owner)
    const { appFeedPage } = await import('#/platform/lists')
    return appFeedPage(context.owner.person, data.before)
  })

/** A page of the Biblioteca (#3682) of the profile in use, or null when the engine cannot run or the cursor is of another
 * order. Shared by the page and the server, so nothing here imports the engine outside the handler. */
export const readToWatch = createServerFn({ method: 'GET' })
  .middleware([profileMiddleware])
  .validator((value: unknown) => {
    const fields = (value ?? {}) as Record<string, unknown>
    const { cursor } = fields
    return {
      ...toWatchFields(fields),
      ...(typeof cursor === 'string' && { cursor }),
    }
  })
  .handler(async ({ context, data }) => {
    requireOwner(context.owner)
    const { appToWatch } = await import('#/platform/film-page')
    return appToWatch(context.owner.person, data)
  })

// The Histórico's reads (#1743, map #1740): the logged-in Dono's own (`/historico`) and a Perfil's. Shared by the pages and
// the server, so nothing here imports the engine outside a handler.

/** The cursor a read takes: the page before's `next`. */
const beforeOf = (value: unknown) =>
  typeof value === 'string' && value !== '' ? value : undefined

/** A page of the logged-in Dono's Histórico, or null when the engine cannot run. A request with no Dono is refused: the page
 * gate does not protect a server function. */
export const readMyHistory = createServerFn({ method: 'GET' })
  .middleware([profileMiddleware])
  .validator((value: unknown) => {
    const fields = (value ?? {}) as Record<string, unknown>
    return { before: beforeOf(fields.before), kinds: kindSides(fields) }
  })
  .handler(async ({ context, data }) => {
    requireOwner(context.owner)
    const { appHistoryPage } = await import('#/platform/lists')
    const person = context.owner.person
    const page = await appHistoryPage(
      person,
      person,
      data.before,
      'self',
      true,
      data.kinds,
    )
    return page === 'unknown' ? null : page
  })

/** A page of the Histórico on the Perfil at `handle`, as the logged-in Pessoa (or nobody) sees it; her own in the follower's
 * view only when she asks for it on her own (#1683). Null where she has no Perfil for him or the engine cannot run. */
export const readProfileHistory = createServerFn({ method: 'GET' })
  .middleware([profileMiddleware])
  .validator((value: unknown) => {
    const fields = (value ?? {}) as Record<string, unknown>
    return {
      handle: pathSlug(fields.handle),
      before: beforeOf(fields.before),
      asFollower: fields.asFollower === true,
      kinds: kindSides(fields),
    }
  })
  .handler(async ({ context, data }) => {
    const { appHistoryPage } = await import('#/platform/lists')
    const viewer = context.owner?.person ?? null
    const as =
      data.asFollower && viewer === data.handle ? 'follower' : ('self' as const)
    const page = await appHistoryPage(
      data.handle,
      viewer,
      data.before,
      as,
      false,
      data.kinds,
    )
    return page === 'unknown' ? null : page
  })

// The Resenhas tab of Amigos (#1680): its first page and each page after, as the list scrolls. Shared by the page and
// the server, so nothing here imports the engine outside a handler.

/** The `next` of the page before, as the engine gave it; anything else is
 * the first page. */
const cursorOf = (value: unknown): string | undefined =>
  typeof value === 'string' && value !== '' ? value : undefined

/** A page of the Resenhas the logged-in Pessoa sees. */
export const readWriteupsPage = createServerFn({ method: 'GET' })
  .middleware([profileMiddleware])
  .validator((data: unknown) => ({
    cursor: cursorOf((data as { cursor?: unknown } | null)?.cursor),
  }))
  .handler(async ({ context, data }) => {
    requireOwner(context.owner)
    const { appWriteupsPage } = await import('#/platform/lists')
    return appWriteupsPage(context.owner.person, data.cursor)
  })

export const removeEpisode = createServerFn({ method: 'POST' })
  .middleware([profileMiddleware])
  .validator((episode: string) => {
    if (typeof episode !== 'string' || !/^tt[0-9]+$/.test(episode))
      throw new Error('Invalid episode')
    return episode
  })
  .handler(async ({ context, data }) => {
    requireOwner(context.owner)
    const { appRemoveEpisode } = await import('#/platform/lists')
    return appRemoveEpisode(context.owner, data)
  })
