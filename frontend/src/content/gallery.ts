import { createServerFn } from '@tanstack/react-start'
import { searchParam } from './catalog-search'
import {
  asksForAPessoa,
  ratingModeSearch,
  gallerySearch,
  isSagaId,
} from './gallery-search'
import { ownerMiddleware, pathSlug, requireOwner } from './owner'
import type { TagAnswer } from '#/platform/people'
import {
  GRID_PAGE,
  ROW_PAGE,
  releasesAskForAPessoa,
  releasesSearch,
  type ReleasesSearch,
} from './paths'
import { input, type Command, submit, segment } from './form-fields'
import { requestContext, parameter } from '#/platform/form-post'

/** What a page of a list asks for: the query and the cursor the last
 * page gave (none for the first, #894). */
function pageQuery<S>(read: (search: Record<string, unknown>) => S) {
  return (value: unknown) => {
    const { search, cursor } = (value ?? {}) as {
      search?: unknown
      cursor?: unknown
    }
    return {
      search: read((search ?? {}) as Record<string, unknown>),
      ...(typeof cursor === 'string' &&
        cursor !== '' && { cursor: cursor.slice(0, 2000) }),
    }
  }
}

// With no Dono, the Galeria's and the Lançamentos' reads below answer as a visitor reads them, but a query that asks
// for a Pessoa (`asksForAPessoa`, `releasesAskForAPessoa`) is refused as every Dono's server function refuses
// (`requireOwner`): a Dono whose login ran out mid-visit gets that error, not a list without her filters under the
// same query key. A visitor's own address never asks: her routes drop it.

/** A page of the Galeria the query asks for, as the logged-in Dono sees it
 * (`galleryPage`): her Já vistos and her Watchlist are the ones "Já vi"
 * and "Na minha lista" read. With no Dono, as a visitor reads it (#2061):
 * the Catálogo alone, the same for every visitor. */
export const readGallery = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .validator(pageQuery(gallerySearch))
  .handler(async ({ context, data }) => {
    const { appGallery, appVisitorGallery } = await import('#/platform/people')
    if (context.owner)
      return appGallery(context.owner.person, data.search, data.cursor)
    if (asksForAPessoa(data.search)) requireOwner(context.owner)
    return appVisitorGallery(data.search, data.cursor)
  })

// The grid and its two menus share a request on entry. Filter changes and later pages still read the grid alone. A
// visitor (#2061) gets the grid alone: Chegou and the Indicação are a Dono's.
export const readExploreLanding = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .validator((value: unknown) =>
    gallerySearch((value ?? {}) as Record<string, unknown>),
  )
  .handler(async ({ context, data }) => {
    if (!context.owner) {
      if (asksForAPessoa(data)) requireOwner(context.owner)
      const { appVisitorGallery } = await import('#/platform/people')
      return {
        gallery: await appVisitorGallery(data),
        arrivals: null,
        sessions: [],
      }
    }
    const viewer = context.owner.person
    const [{ appGallery }, { appArrivalsPage }, { appNominationSessions }] =
      await Promise.all([
        import('#/platform/people'),
        import('#/platform/people'),
        import('#/platform/session-votes'),
      ])
    const [gallery, arrivals, sessions] = await Promise.all([
      appGallery(viewer, data),
      appArrivalsPage(viewer).catch(() => null),
      appNominationSessions(viewer).catch(() => []),
    ])
    return { gallery, arrivals, sessions }
  })

/** What film `id`'s poster says now for the logged-in Dono (#1695): her
 * Já visto and the list it is on, after an action in its sheet or page. */
export const readPosterMark = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .validator(pathSlug)
  .handler(async ({ context, data }) => {
    requireOwner(context.owner)
    const { appPosterMark } = await import('#/platform/people')
    return appPosterMark(context.owner.person, data)
  })

/** How many films the Galeria's filters leave (#989), for the filter
 * sheet's button as she taps: about `pessoa` in the rating mode, the
 * logged-in Dono otherwise, and with no Dono as a visitor (#2061). */
export const readGalleryCount = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .validator((value: unknown) => {
    const { search, pessoa } = (value ?? {}) as {
      search?: unknown
      pessoa?: unknown
    }
    return {
      search: gallerySearch((search ?? {}) as Record<string, unknown>),
      ...(typeof pessoa === 'string' &&
        /^[a-z0-9][a-z0-9-]{0,63}$/.test(pessoa) && { pessoa }),
    }
  })
  .handler(async ({ context, data }) => {
    const { appGalleryCount, appVisitorGalleryCount } =
      await import('#/platform/people')
    if (!context.owner) {
      if (asksForAPessoa(data.search)) requireOwner(context.owner)
      return appVisitorGalleryCount(data.search)
    }
    return appGalleryCount(context.owner.person, data.search, data.pessoa)
  })

/** The open Sessions where the logged-in Dono is a Presente, for the
 * posters' Indicação (#567). */
export const readNominationSessions = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .handler(async ({ context }) => {
    requireOwner(context.owner)
    const { appNominationSessions } = await import('#/platform/session-votes')
    return appNominationSessions(context.owner.person)
  })

/** The Galeria's rating mode (#569): a page of the films the Pessoa of
 * `pessoa` (the Dono's own when absent) has not seen, if the Dono may rate
 * for her. */
export const readRatingMode = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .validator(pageQuery(ratingModeSearch))
  .handler(async ({ context, data }) => {
    requireOwner(context.owner)
    const { appRatingMode } = await import('#/platform/people')
    return appRatingMode(context.owner, data.search, data.cursor)
  })

/** The Galeria's saga and credit searches (#1692): the Catálogo's, so a
 * visitor's filter sheet has them too (#2061). */
export const readFilterItems = createServerFn({ method: 'GET' })
  .validator((value: unknown) => {
    const { field, query } = (value ?? {}) as Record<string, unknown>
    const text = searchParam(query)
    if (
      text === undefined ||
      (field !== 'sagas' && field !== 'composers' && field !== 'studios')
    )
      throw new Error('invalid filter search')
    return { field, query: text } as const
  })
  .handler(async ({ data }) => {
    const { appFilterItems } = await import('#/platform/people')
    return appFilterItems(data.field, data.query)
  })

// The tag picker's search as the Dono types (#588): a server function over the engine's `searchTags`. It reads the
// tag vocabulary alone, nothing of a Pessoa, so a visitor's filter sheet has it too (map #2059).

const readTagSearch = createServerFn({ method: 'GET' })
  .validator((value: unknown) => {
    const text = searchParam(value)
    if (text === undefined) throw new Error('query required')
    return text
  })
  .handler(async ({ data }): Promise<TagAnswer> => {
    const { appTagSearch } = await import('#/platform/people')
    return appTagSearch(data)
  })

/** The tags whose name or pt-BR label has `text`. */
export const searchTagsFor = (text: string): Promise<TagAnswer> =>
  readTagSearch({ data: text })

// The home's Prateleiras (#654) and a page of one of them (#1479), for the row that loads more as it scrolls and the
// shelf's own page. Shared by the page and the server, so nothing here imports the engine outside a handler.

/** The home's Prateleiras (`appHomeShelves`), for the logged-in Dono. A
 * request with no Dono is refused: the page gate does not protect a
 * server function. */
export const readHomeShelves = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .handler(async ({ context }) => {
    requireOwner(context.owner)
    const { appHomeShelves } = await import('#/platform/sessions')
    return appHomeShelves(context.owner.person)
  })

const shelfRequest = (data: unknown) => {
  const given = (data ?? {}) as {
    slug?: unknown
    cursor?: unknown
    size?: unknown
  }
  const slug =
    typeof given.slug === 'string' && given.slug.length <= 80 ? given.slug : ''
  const cursor = Number(given.cursor ?? 0)
  return {
    slug,
    cursor: Number.isInteger(cursor) && cursor >= 0 ? cursor : 0,
    size: given.size === GRID_PAGE ? GRID_PAGE : ROW_PAGE,
  }
}

/** A page of the logged-in Dono's shelf `slug` from `cursor`: 'unknown'
 * for a shelf she has none of today, null when the engine refused. */
export const readShelfPage = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .validator(shelfRequest)
  .handler(async ({ context, data }) => {
    requireOwner(context.owner)
    const { appShelfPage } = await import('#/platform/sessions')
    return appShelfPage(context.owner.person, data)
  })

export const readOwnerSagaCards = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .validator((data: { query: string | null }) => {
    const { query } = data
    if (query !== null && typeof query !== 'string')
      throw new Error('saga search required')
    return { query }
  })
  .handler(async ({ context, data }) => {
    requireOwner(context.owner)
    const [{ appEngine }, { sagaCards }] = await Promise.all([
      import('#/platform/engine'),
      import('#/platform/people'),
    ])
    return sagaCards(appEngine(), data.query)
  })

export const readOwnerSagaFilms = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .validator((data: { saga: string; person?: string }) => {
    if (
      !isSagaId(data.saga) ||
      (data.person !== undefined && typeof data.person !== 'string')
    )
      throw new Error('saga choice required')
    return data
  })
  .handler(async ({ context, data }) => {
    requireOwner(context.owner)
    const [{ appEngine }, { ownerSagaChoice }] = await Promise.all([
      import('#/platform/engine'),
      import('#/platform/people'),
    ])
    return ownerSagaChoice(appEngine(), context.owner, data.saga, data.person)
  })

/** What `/lancamentos` shows (`appReleases`), for the logged-in Dono, with
 * the order and the filters of the address. With no Dono, as a visitor
 * reads it (#2062): the Catálogo's part alone, the same for every visitor. */
export const readReleases = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .validator((value: unknown) =>
    releasesSearch(
      typeof value === 'object' && value !== null
        ? (value as Record<string, unknown>)
        : {},
    ),
  )
  .handler(({ context, data }) => {
    if (!context.owner && releasesAskForAPessoa(data))
      requireOwner(context.owner)
    return releasesPage(context.owner?.person ?? null, data)
  })

/** The Lançamentos for `viewer`, or as a visitor reads them with none
 * (`platform/open-releases.ts`, kept 10 minutes). Server only: the imports
 * are inside, so the browser bundle never sees the engine. */
export async function releasesPage(
  viewer: string | null,
  search: ReleasesSearch,
) {
  const [{ appEngine, logEngineError }, { readReleasesPage }] =
    await Promise.all([
      import('#/platform/engine'),
      import('#/platform/open-releases'),
    ])
  return readReleasesPage(appEngine(), logEngineError, viewer, search)
}

// The Lançamentos' link preview (#2065, map #2059): the page's loader reads its tags here, as a visitor reads the
// page (Nos cinemas by popularity or by date, with the query's genres), whoever is logged in. When the engine cannot
// run, no tag: the site's defaults stay.

/** The tags of `/lancamentos` with the query `data`. */
export const readReleasesPreview = createServerFn({ method: 'GET' })
  .validator((data: unknown) =>
    releasesSearch((data ?? {}) as Record<string, unknown>),
  )
  .handler(async ({ data }) => {
    const [{ releasesPath, releasesPreview }, { previewTags }, { siteOrigin }] =
      await Promise.all([
        import('#/platform/releases-card'),
        import('#/platform/title-card'),
        import('./site-origin'),
      ])
    const [page, origin] = await Promise.all([
      releasesPage(null, data),
      siteOrigin(),
    ])
    return previewTags(
      origin,
      releasesPath(data),
      page === null ? null : releasesPreview(data, page),
    )
  })

const filmActionInput = input({
  action: 'acao',
  id: 'id',
  side: 'lado',
  rating: 'nota',
  replaces: 'substitui',
  text: 'texto',
  day: 'dia',
  unknownDay: 'nao-lembro',
  rewatch: 'revisto',
  thought: 'achou',
  spoiler: 'spoiler',
  onlyMe: 'so-eu',
})
export type FilmActionInput = ReturnType<typeof filmActionInput.read>
export type FilmActionCommand = Command<FilmActionInput>

const nominateFromGalleryInput = input({
  session: 'sessao',
  film: 'filme',
})
export type NominateFromGalleryInput = ReturnType<
  typeof nominateFromGalleryInput.read
>
export type NominateFromGalleryCommand = Command<NominateFromGalleryInput>

export const markSeenInput = input(
  { film: 'filme', rating: 'nota' },
  { undo: 'desfazer' },
)
export type MarkSeenInput = ReturnType<typeof markSeenInput.read>
export type MarkSeenCommand = Command<MarkSeenInput>

const toggleWatchlistInput = input({ film: 'filme', on: 'lista' })
export type ToggleWatchlistInput = ReturnType<typeof toggleWatchlistInput.read>
export type ToggleWatchlistCommand = Command<ToggleWatchlistInput>

export const showActionInput = input(
  {
    action: 'acao',
    now: 'agora',
    upTo: 'ate',
    person: 'pessoa',
    show: 'serie',
    back: 'voltar',
  },
  { episodes: 'episodio' },
)
export type ShowActionInput = ReturnType<typeof showActionInput.read>
export type ShowActionCommand = Command<ShowActionInput>

const filmActionMutation = createServerFn({ method: 'POST' })
  .validator(
    (data: {
      film: string
      input: ReturnType<typeof filmActionInput.read>
    }) => ({
      film: data.film,
      input: filmActionInput.decode(data.input),
    }),
  )
  .handler(async ({ data }) => {
    const { serveFilmAction } = await import('#/platform/film-page')
    return serveFilmAction(
      { ...requestContext(), data: data.input },
      parameter(data.film),
    )
  })
const directFilmAction = submit(filmActionMutation, (form, url) => ({
  film: segment(url, 2),
  input: filmActionInput.read(form),
}))

export async function filmActionSubmit(address: string, form: FormData) {
  const person = form.get('_reader')
  const title = form.get('_title')
  const version = form.get('_version')
  const input = filmActionInput.read(form)
  if (
    typeof person === 'string' &&
    typeof version === 'string' &&
    [
      'nota',
      'registrar',
      'vez',
      'nao-vi',
      'quero-ver',
      'tirar-da-lista',
    ].includes(input.action ?? '')
  ) {
    const { saveEdit } = await import('./edits')
    return saveEdit({
      id: crypto.randomUUID(),
      person,
      version,
      film: segment(new URL(address, 'https://app.invalid')),
      input: { ...input, title: typeof title === 'string' ? title : '' },
    })
  }
  return directFilmAction(address, form)
}
const nominateFromGalleryMutation = createServerFn({ method: 'POST' })
  .validator(nominateFromGalleryInput.decode)
  .handler(async ({ data }) => {
    const { serveNominateFromGallery } =
      await import('#/platform/session-votes')
    return serveNominateFromGallery({ ...requestContext(), data })
  })
export const nominateFromGallerySubmit = submit(
  nominateFromGalleryMutation,
  nominateFromGalleryInput.read,
)

const markSeenMutation = createServerFn({ method: 'POST' })
  .validator(markSeenInput.decode)
  .handler(async ({ data }) => {
    const { serveMarkSeen } = await import('#/platform/people')
    return serveMarkSeen({ ...requestContext(), data })
  })
export const markSeenSubmit = submit(markSeenMutation, markSeenInput.read)

const toggleWatchlistMutation = createServerFn({ method: 'POST' })
  .validator(toggleWatchlistInput.decode)
  .handler(async ({ data }) => {
    const { serveToggleWatchlist } = await import('#/platform/people')
    return serveToggleWatchlist({ ...requestContext(), data })
  })
export const toggleWatchlistSubmit = submit(
  toggleWatchlistMutation,
  toggleWatchlistInput.read,
)

const showActionMutation = createServerFn({ method: 'POST' })
  .validator(showActionInput.decode)
  .handler(async ({ data }) => {
    const { serveShowAction } = await import('#/platform/film-page')
    return serveShowAction({ ...requestContext(), data })
  })
export const showActionSubmit = submit(showActionMutation, showActionInput.read)
