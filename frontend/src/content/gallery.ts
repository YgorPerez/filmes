import type { BrowseOption } from '@filmes/engine'
import type { ListOptions, LIST_GROUPS } from './gallery-search'
import { createServerFn } from '@tanstack/react-start'
import { searchParam } from './catalog-search'
import { ratingModeSearch, gallerySearch, isSagaId } from './gallery-search'
import { ownerMiddleware, pathSlug, requireOwner } from './owner'
import type { TagAnswer } from '#/platform/people'
import { GRID_PAGE, ROW_PAGE, releasesSearch } from './paths'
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

/** A page of the Galeria the query asks for, as the logged-in Dono sees it
 * (`galleryPage`): her Já vistos and her Watchlist are the ones "Já vi"
 * and "Na minha lista" read. */
export const readGallery = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .validator(pageQuery(gallerySearch))
  .handler(async ({ context, data }) => {
    requireOwner(context.owner)
    const { appGallery } = await import('#/platform/people')
    return appGallery(context.owner.person, data.search, data.cursor)
  })

// The grid and its two menus share a request on entry. Filter changes and later pages still read the grid alone.
export const readExploreLanding = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .validator((value: unknown) =>
    gallerySearch((value ?? {}) as Record<string, unknown>),
  )
  .handler(async ({ context, data }) => {
    requireOwner(context.owner)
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
 * logged-in Dono otherwise. */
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
    requireOwner(context.owner)
    const { appGalleryCount } = await import('#/platform/people')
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

/** The Galeria's saga and credit searches (#1692). */
export const readFilterItems = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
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
  .handler(async ({ context, data }) => {
    requireOwner(context.owner)
    const { appFilterItems } = await import('#/platform/people')
    return appFilterItems(data.field, data.query)
  })

// The tag picker's search as the Dono types (#588): a server function over the engine's `searchTags`.

const readTagSearch = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .validator((value: unknown) => {
    const text = searchParam(value)
    if (text === undefined) throw new Error('query required')
    return text
  })
  .handler(async ({ context, data }): Promise<TagAnswer> => {
    requireOwner(context.owner)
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
 * the order and the filters of the address. A request with no Dono is
 * refused: the page gate does not protect a server function. */
export const readReleases = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .validator((value: unknown) =>
    releasesSearch(
      typeof value === 'object' && value !== null
        ? (value as Record<string, unknown>)
        : {},
    ),
  )
  .handler(async ({ context, data }) => {
    requireOwner(context.owner)
    const { appReleases } = await import('#/platform/operations')
    return appReleases(context.owner.person, data)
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
export const filmActionSubmit = submit(filmActionMutation, (form, url) => ({
  film: segment(url, 2),
  input: filmActionInput.read(form),
}))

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

type FilterOption = { value: string; label: string }
export const RATINGS = [6, 7, 7.5, 8, 8.5]
export const VOTES = [1000, 10000, 100000, 500000]
export const LIST_FILTERS = {
  groups: {
    genres: 'Gênero',
    moods: 'Clima',
    decades: 'Década',
    services: 'Onde assistir',
    countries: 'País',
    languages: 'Idioma original',
    awards: 'Prêmio',
    curatedLists: 'Lista curada',
    tags: 'Tag',
    people: 'Diretor ou ator',
    sagas: 'Saga ou franquia',
    composers: 'Compositor',
    studios: 'Estúdio',
  },
  /** A decade as Explorar and Pedir filme both say it (#1556): "anos 90",
   * "anos 2000". */
  decadeOf: (year: number) =>
    year < 2000 ? `anos ${String(year).slice(2)}` : `anos ${year}`,
  nominees: (award: string) => `${award} (indicados)`,
  findTag: 'Buscar tag',
  findSaga: 'Buscar saga',
  findComposer: 'Buscar compositor',
  findStudio: 'Buscar estúdio',
  findPerson: 'Buscar diretor ou ator',
  /** The toast after a tap on the band took a filter out. */
  removed: (label: string) => `Tirei ${label}.`,
  removedExcluded: (label: string) => `Tirei sem ${label}.`,
  undo: 'Desfazer',
  /** The plain form's disclosure, before the script runs. */
  summary: (n: number) => (n === 0 ? 'Filtros' : `Filtros · ${n}`),
  /** The Clima group in Nova Sessão's and Editar o pedido's sheet: the
   * page's Clima chips pull the order, these keep or take out (#1040).
   * Only "Só de" and "Nada de" here (#1294), never the page's meaning. */
  sessionMoods: 'Só de um Clima, ou nada de um',
  /** A chip of it, on: "só leve", "nada de leve". */
  sessionMoodOf: (label: string, state: 'include' | 'exclude') =>
    state === 'include' ? `só ${label}` : `nada de ${label}`,
  /** Under it: the page's picks, which keep pulling. */
  sessionMoodsHint: (picked: readonly string[]) =>
    picked.length === 0
      ? 'Um toque deixa só o Clima, outro tira. Os Climas da página continuam puxando.'
      : `Na página: ${picked.join(', ')}. Os Climas da página continuam puxando; aqui, um toque deixa só o Clima, outro tira.`,
  servicesHint:
    'Assinatura, grátis ou com anúncios. Cada filme é conferido no serviço depois que você aplica, então a conta é um máximo. Dados: JustWatch.',
}

// The groups of the list filters' sheet (#989), from the engine's options and what the state has on. No value carries
// a count: the engine's options count the whole Catálogo, films and Séries together, and the sheet's button counts
// the selection, so the two disagreed (#1040).

/** The decades the sheet offers, the newest first. */
const DECADES = Array.from({ length: 11 }, (_, i) => 2020 - i * 10)

const browse = (options: readonly BrowseOption[]): FilterOption[] =>
  options.map((o) => ({ value: o.id, label: o.label }))

/** The words that stay as they are when "língua" goes: no masculine of
 * their own ("persa", "croata", "vietnamita"). */
const SAME_IN_BOTH = /(?:ita|ata|persa|maia)$/u

/** A word of a language's name said of "idioma", not of "língua" (#1556):
 * "turca" is "turco", "inglesa" "inglês", "alemã" "alemão", "espanhola"
 * "espanhol". */
const masculine = (word: string) => {
  if (SAME_IN_BOTH.test(word)) return word
  if (word.endsWith('esa')) return `${word.slice(0, -3)}ês`
  if (word.endsWith('ã')) return `${word.slice(0, -1)}ão`
  if (word.endsWith('ola')) return word.slice(0, -1)
  if (word.endsWith('a')) return `${word.slice(0, -1)}o`
  return word
}

/** A language as the chip says it (#1043): the Wikidata label without its
 * "língua", in lower case, so "Língua tâmil" is "tâmil" beside "inglês";
 * the words that agreed with "língua" in the masculine (#1556), so
 * "Língua turca" is "turco". */
const languageLabel = (label: string) => {
  const bare = label.replace(/^(?:língua|idioma)\s+/iu, '')
  const lower = bare.charAt(0).toLocaleLowerCase('pt-BR') + bare.slice(1)
  return bare === label ? lower : lower.split(' ').map(masculine).join(' ')
}

/** A label as a key: no case, no accent. */
const keyOf = (label: string) =>
  label
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLocaleLowerCase('pt-BR')
    .trim()

/** What each group offers, before the values on are added. The tags leave
 * out what another group already offers by the same name: a prize, a
 * list, a genre or a Clima (#1043). */
export function offered(
  options: ListOptions,
): Record<(typeof LIST_GROUPS)[number], FilterOption[]> {
  const taken = new Set(
    [
      ...options.genres.map((g) => g.label),
      ...options.moods,
      ...options.awards.map((a) => a.label),
      ...options.curatedLists.map((l) => l.label),
    ].map(keyOf),
  )
  return {
    genres: browse(options.genres),
    moods: options.moods.map((mood) => ({ value: mood, label: mood })),
    decades: DECADES.map((year) => ({
      value: String(year),
      label: LIST_FILTERS.decadeOf(year),
    })),
    services: options.services.map((s) => ({
      value: String(s.id),
      label: s.name,
    })),
    countries: browse(options.countries),
    languages: browse(options.languages).map((o) => ({
      ...o,
      label: languageLabel(o.label),
    })),
    awards: options.awards.map((a) => ({ value: a.id, label: a.label })),
    curatedLists: options.curatedLists.map((l) => ({
      value: l.id,
      label: l.label,
    })),
    tags: options.tags
      .map((t) => ({ value: t.name, label: t.label ?? t.name }))
      .filter((t) => !taken.has(keyOf(t.label))),
    people: [],
    sagas: [],
    composers: [],
    studios: [],
  }
}

export const SORT_LABELS = {
  votos: 'Mais votados',
  prevista: 'Nota prevista',
  nota: 'Nota do IMDb',
  ano: 'Mais novos',
  antigos: 'Mais antigos',
  curtos: 'Mais curtos',
  longos: 'Mais longos',
  titulo: 'Título (A–Z)',
}
