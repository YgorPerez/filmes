import type {
  BrowseRequest,
  BrowseSort,
  ClassIndRating,
  OfferType,
} from '@filmes/engine'
import {
  asksNominees,
  GALLERY_PARAMS,
  listFiltersOf,
  listQueryOf,
  listStateOf,
  type ListState,
} from './list-filter-params'
import type { RateModeInput } from './taste-inputs'
import { writtenCount, type GivenRating } from './rating-form'
import {
  changesOf,
  countOf,
  isImportForm,
  isImportNotice,
  isImportRefusal,
} from './import-action'

// The Galeria's query (#556, map #452): every filter lives in the address,
// so a filtered Galeria is a link. The pages are not in it: the app adds
// them as the grid scrolls (#894). What the query says becomes
// `browseCatalog`'s request. Client-safe.

/** Explorar is the Galeria (#1478): `/galeria` redirects here. */
export const GALLERY_PATH = '/explorar'

/** The orders, in the Ordenar menu's order (#1543). */
export const GALLERY_SORTS = [
  'votos',
  'prevista',
  'nota',
  'ano',
  'antigos',
  'curtos',
  'longos',
  'titulo',
] as const
type GallerySort = (typeof GALLERY_SORTS)[number]

const SORT_OF: Readonly<Record<GallerySort, BrowseSort>> = {
  votos: 'votes',
  prevista: 'predicted',
  nota: 'rating',
  ano: 'year',
  antigos: 'oldest',
  curtos: 'shortest',
  longos: 'longest',
  titulo: 'title',
}

/** The list filters' fields (#989): each group's values to include and
 * to exclude, comma lists; one decade or one service alone is a number
 * (`plainly`). */
type ListFields = Partial<Record<(typeof LIST_KEYS)[number], string | number>>

const LIST_KEYS = [
  'genero',
  'sem-genero',
  'clima',
  'sem-clima',
  'decada',
  'sem-decada',
  'servico',
  'sem-servico',
  'pais',
  'sem-pais',
  'idioma',
  'sem-idioma',
  'premio',
  'sem-premio',
  'curadoria',
  'sem-curadoria',
  'tag',
  'sem-tag',
  'com',
  'sem-com',
  'saga',
  'sem-saga',
  'compositor',
  'sem-compositor',
  'estudio',
  'sem-estudio',
] as const

/** The query as the route keeps it: only what differs from the plain
 * Galeria (the default order). The list filters (genre, Clima, decade,
 * streaming service, country, language, prize, curated list, tag, person, saga, composer and studio)
 * are each two comma lists, what to include and what to exclude (#989):
 * `genero=Drama,Comedy&sem-genero=Horror`. An old link's single value
 * (`genero=Drama`, `decada=1990`) is a list of one. A prize ending in
 * `-indicado` asks for its nominees (#658). */
export type GallerySearch = ListFields & {
  /** The Séries de TV (#531); films when absent. A page is of one kind. */
  readonly tipo?: 'serie'
  /** The title search (#1478): the films one of whose titles has it, on
   * top of every other filter. */
  readonly q?: string
  readonly nota?: number
  readonly votos?: number
  /** "Classificação até" (#1102): a ClassInd badge, L to 16. */
  readonly classificacao?: GalleryAgeRating
  /** With a service on, the offers that count (#1177): a comma list of
   * `GALLERY_OFFERS`, in their order; absent, assinatura and grátis. */
  readonly oferta?: string
  /** "Este ano" or "Ano passado" (#1177), counted from the engine's Today. */
  readonly ano?: GalleryYear
  readonly visto?: 'sim' | 'nao'
  readonly lista?: 'sim'
  /** A Lista opened from Estatísticas, distinct from the watchlist. */
  readonly lista_id?: string
  /** Only "Os 250 de maior nota" (#658). */
  readonly maior_nota?: 'sim'
  readonly ordem?: GallerySort
}

/** The badges "Classificação até" offers (#1102): 18 lets every rated
 * film in, so it is no filter a parent asks for. An age is a number, so
 * the router writes it plainly (`classificacao=12`, not in quotes). */
export const GALLERY_AGE_RATINGS = ['L', 10, 12, 14, 16] as const
type GalleryAgeRating = (typeof GALLERY_AGE_RATINGS)[number]

const ageRating = (value: unknown) =>
  GALLERY_AGE_RATINGS.find((badge) => String(badge) === String(value))

/** The engine's badge of the query's. */
const badgeOf = (rating: GalleryAgeRating) => String(rating) as ClassIndRating

/** The offers a service filter may count (#1177), as the address names
 * them, in the order it writes them. */
export const GALLERY_OFFERS = [
  'assinatura',
  'gratis',
  'aluguel',
  'compra',
] as const
export type GalleryOffer = (typeof GALLERY_OFFERS)[number]

/** What counts with no `oferta`: as before the choice (#559). */
const DEFAULT_OFFERS: ReadonlyArray<GalleryOffer> = ['assinatura', 'gratis']

const OFFER_TYPE: Readonly<Record<GalleryOffer, OfferType>> = {
  assinatura: 'subscription',
  gratis: 'free',
  aluguel: 'rent',
  compra: 'buy',
}

/** The `oferta` of the offers chosen: nothing for none or the default. */
export function offerField(chosen: ReadonlyArray<string>): string | undefined {
  const offers = GALLERY_OFFERS.filter((offer) => chosen.includes(offer))
  const field = offers.join(',')
  return field === '' || field === DEFAULT_OFFERS.join(',') ? undefined : field
}

/** The offers that count for the query: its own, or the default. A
 * form's repeated `oferta` reaches a first render as a list, before the
 * address is rewritten as a comma list. */
export function offersOf(search: {
  readonly oferta?: string | ReadonlyArray<string>
}): ReadonlyArray<GalleryOffer> {
  if (search.oferta === undefined) return DEFAULT_OFFERS
  const chosen = [search.oferta].flat().flatMap((value) => value.split(','))
  return GALLERY_OFFERS.filter((offer) => chosen.includes(offer))
}

/** The address's `oferta` (a form's repeated field, or a comma list),
 * which only a service filter reads: with none on, it is dropped. */
function offers(value: unknown, lists: Readonly<Record<string, unknown>>) {
  if (lists.servico === undefined && lists['sem-servico'] === undefined)
    return undefined
  const values = (Array.isArray(value) ? value : [value])
    .filter((v): v is string => typeof v === 'string')
    .flatMap((v) => v.split(','))
  return offerField(values)
}

export const GALLERY_YEARS = ['este', 'passado'] as const
type GalleryYear = (typeof GALLERY_YEARS)[number]

/** The keys in the order a link writes them. */
const KEYS = [
  'tipo',
  'q',
  ...LIST_KEYS,
  'nota',
  'votos',
  'classificacao',
  'oferta',
  'ano',
  'lista_id',
  'visto',
  'lista',
  'maior_nota',
  'ordem',
] as const satisfies ReadonlyArray<keyof GallerySearch>

/** A number from the URL (a string) or from the router (already a number). */
const numberOf = (value: unknown): number | undefined => {
  const n =
    typeof value === 'number'
      ? value
      : typeof value === 'string' && value.trim() !== ''
        ? Number(value)
        : Number.NaN
  return Number.isFinite(n) ? n : undefined
}

function rating(value: unknown) {
  const n = numberOf(value)
  return n !== undefined && n > 0 && n <= 10 ? n : undefined
}

function votes(value: unknown) {
  const n = numberOf(value)
  return n !== undefined && Number.isInteger(n) && n > 0 ? n : undefined
}

/** The longest title search the address keeps. */
const MAX_QUERY = 100

/** The title search from the address: its text, trimmed; none when empty. */
function titleQuery(value: unknown) {
  if (typeof value !== 'string' && typeof value !== 'number') return undefined
  const text = String(value).trim().slice(0, MAX_QUERY)
  return text === '' ? undefined : text
}

const sort = (value: unknown) =>
  GALLERY_SORTS.find((s) => s === value && s !== 'votos')

/** A list field of digits alone (one decade, one service) as a number:
 * the router writes a string that reads as a number in quotes
 * (`decada=%221990%22`), and a number plainly (`decada=1990`), so the
 * address stays the one a link writes (#1040). */
const plainly = (lists: Readonly<Record<string, string>>) =>
  Object.fromEntries(
    Object.entries(lists).map(([key, value]) => [
      key,
      /^\d+$/.test(value) ? Number(value) : value,
    ]),
  )

/** The Galeria's query from the address; a value that is not a filter's
 * is dropped, so a broken link opens the plain Galeria. */
export function gallerySearch(search: Record<string, unknown>): GallerySearch {
  const lists = plainly(
    listQueryOf(listStateOf(search, GALLERY_PARAMS), GALLERY_PARAMS),
  )
  const read: Record<string, unknown> = {
    tipo: search.tipo === 'serie' ? 'serie' : undefined,
    q: titleQuery(search.q),
    ...lists,
    nota: rating(search.nota),
    votos: votes(search.votos),
    classificacao: ageRating(search.classificacao),
    oferta: offers(search.oferta, lists),
    ano: GALLERY_YEARS.find((year) => year === search.ano),
    visto:
      search.visto === 'sim' || search.visto === 'nao'
        ? search.visto
        : undefined,
    lista_id:
      (typeof search.lista_id === 'string' ||
        typeof search.lista_id === 'number') &&
      /^[0-9a-f]{10}$/.test(String(search.lista_id))
        ? String(search.lista_id)
        : undefined,
    lista: search.lista === 'sim' ? 'sim' : undefined,
    maior_nota: search.maior_nota === 'sim' ? 'sim' : undefined,
    ordem: sort(search.ordem),
  }
  return Object.fromEntries(
    KEYS.flatMap((key) => (read[key] === undefined ? [] : [[key, read[key]]])),
  ) as GallerySearch
}

/** The list filters of the query, as the filter sheet holds them. */
export const galleryListState = (search: GallerySearch): ListState =>
  listStateOf(search, GALLERY_PARAMS)

/** The query with the list filters of `state` in place of its own. */
export function withListState(
  search: GallerySearch,
  state: ListState,
): GallerySearch {
  const rest = Object.fromEntries(
    Object.entries(search).filter(
      ([key]) => !(LIST_KEYS as readonly string[]).includes(key),
    ),
  )
  return gallerySearch({ ...rest, ...listQueryOf(state, GALLERY_PARAMS) })
}

/** `browseCatalog`'s request for the query, about the Pessoa `person`
 * (whoever looks), with no page: the platform walks the pages. */
export function browseRequestOf(
  search: GallerySearch,
  person: string,
): BrowseRequest {
  const state = galleryListState(search)
  const lists = listFiltersOf(state)
  return {
    ...(search.tipo === 'serie' && { kind: 'show' as const }),
    ...(search.q !== undefined && { q: search.q }),
    ...lists,
    ...(state.awards !== undefined && {
      awardStatus: asksNominees(state)
        ? ('nominated' as const)
        : ('won' as const),
    }),
    ...(search.nota !== undefined && { minRating: search.nota }),
    ...(search.votos !== undefined && { minVotes: search.votos }),
    ...(search.classificacao !== undefined && {
      maxAgeRating: badgeOf(search.classificacao),
    }),
    ...(search.oferta !== undefined && {
      offerTypes: offersOf(search).map((offer) => OFFER_TYPE[offer]),
    }),
    ...(search.ano !== undefined && {
      releaseYear:
        search.ano === 'este' ? ('this' as const) : ('last' as const),
    }),
    ...((search.visto !== undefined ||
      search.lista !== undefined ||
      search.ordem === 'prevista') && {
      person,
    }),
    ...(search.visto !== undefined && {
      seen: search.visto === 'sim' ? 'seen' : 'unseen',
    }),
    ...(search.lista !== undefined && { onWatchlist: true }),
    ...(search.lista_id !== undefined && { filmList: search.lista_id }),
    ...(search.maior_nota !== undefined && { topRated: true }),
    sort: SORT_OF[search.ordem ?? 'votos'],
  }
}

/** The Galeria's address for the query. */
export function galleryHref(search: GallerySearch): string {
  const query = new URLSearchParams()
  for (const key of KEYS) {
    const value = search[key]
    if (value !== undefined) query.set(key, String(value))
  }
  const text = query.toString()
  return text === '' ? GALLERY_PATH : `${GALLERY_PATH}?${text}`
}

/** The filters that are not a list, each one value (#1102: each has a
 * chip in the band). */
export const OTHER_FILTERS = [
  'nota',
  'votos',
  'classificacao',
  'oferta',
  'ano',
  'lista_id',
  'visto',
  'lista',
  'maior_nota',
] as const satisfies ReadonlyArray<keyof GallerySearch>
export type OtherFilter = (typeof OTHER_FILTERS)[number]

/** How many filters the query turns on: each list value, and each other
 * filter; not the kind, the title search nor the order. */
export const filtersOn = (search: GallerySearch) =>
  Object.values(galleryListState(search)).reduce(
    (n, values) => n + Object.keys(values).length,
    0,
  ) + OTHER_FILTERS.filter((key) => search[key] !== undefined).length

/** The query with only its kind and its title search: "buscar sem os
 * filtros" (#1478). */
export const searchOnly = (search: GallerySearch): GallerySearch => ({
  ...(search.tipo !== undefined && { tipo: search.tipo }),
  ...(search.q !== undefined && { q: search.q }),
})

// The Galeria's rating mode (#569, map #452): the Galeria of the films a
// Pessoa has not seen, most voted first, where the logged-in Dono rates
// for herself or for a Pessoa with no account (a guest, a kid). Its query
// is the Galeria's filters, whose taste (`pessoa`, the Dono's own when
// absent) and what Pronto came back with (`feito`, `vistos`, `erro`). Pronto posts
// the draft to `RATING_MODE_SEND` with the page's query in the address:
// `nota.<tt…>` for a Nota of 1 to 10, `visto.<tt…>` for "Vi, sem nota".
// It is Explorar in rating mode (#1508): the same search, quick filters,
// shelves and order, and a shelf of its own, the Sagas (`sagas=sim`), that
// opens the Sagas picker in place of the grid. Client-safe.

export const RATING_MODE_PATH = '/galeria/avaliar'
export const RATING_MODE_SEND = '/galeria/avaliar/enviar'

const REFUSALS = [
  // The draft holds what the page never sends, or nothing.
  'pedido',
  // A film is not in the Catálogo.
  'alvo',
  // `pessoa` is another Dono: she rates for herself.
  'dono',
  // `pessoa` names no one.
  'pessoa',
  'indisponivel',
  'falha',
] as const
export type RatingModeRefusal = (typeof REFUSALS)[number]
const isRefusal = (value: unknown): value is RatingModeRefusal =>
  (REFUSALS as readonly unknown[]).includes(value)

/** The query: the Galeria's filters but "Já vi?", which is always "não". */
export type RatingModeSearch = Omit<GallerySearch, 'visto'> & {
  /** The slug of whose taste; the Dono's own when absent. */
  readonly pessoa?: string
  /** How many Notas Pronto wrote. */
  readonly feito?: number
  /** How many films seen without a Nota Pronto wrote, beside them. */
  readonly vistos?: number
  readonly erro?: RatingModeRefusal
  /** The Sagas shelf (#1508): the sagas to open in place of the grid. */
  readonly sagas?: 'sim'
}

const slug = (value: unknown) =>
  typeof value === 'string' && /^[a-z0-9][a-z0-9-]{0,63}$/.test(value)
    ? value
    : undefined

/** The rating mode's query from the address; what is not one is dropped. */
export function ratingModeSearch(
  search: Record<string, unknown>,
): RatingModeSearch {
  const { visto: _seen, ...filters } = gallerySearch(search)
  const read = {
    ...filters,
    pessoa: slug(search.pessoa),
    feito: writtenCount(search.feito),
    vistos: writtenCount(search.vistos),
    erro: isRefusal(search.erro) ? search.erro : undefined,
    sagas: search.sagas === 'sim' ? ('sim' as const) : undefined,
  }
  return Object.fromEntries(
    Object.entries(read).filter(([, value]) => value !== undefined),
  ) as RatingModeSearch
}

/** The query `browseCatalog` reads: the filters, and "não vi". */
export const unseenSearch = ({
  pessoa: _p,
  feito: _f,
  vistos: _v,
  erro: _e,
  sagas: _s,
  ...filters
}: RatingModeSearch): GallerySearch => ({ ...filters, visto: 'nao' })

/** The address of the rating mode (or of `path`, Pronto's) for `search`. */
export function ratingModeHref(
  search: RatingModeSearch,
  path: string = RATING_MODE_PATH,
): string {
  const { visto: _seen, ...filters } = unseenSearch(search)
  const query = new URLSearchParams(galleryHref(filters).split('?')[1] ?? '')
  for (const key of ['pessoa', 'sagas', 'feito', 'vistos', 'erro'] as const) {
    const value = search[key]
    if (value !== undefined) query.set(key, String(value))
  }
  const text = query.toString()
  return text === '' ? path : `${path}?${text}`
}

/** The ClassInd badge a child of `age` may see (#1116): the highest one
 * at or under her age, L under 10. */
export const badgeForAge = (age: number): GalleryAgeRating =>
  GALLERY_AGE_RATINGS.findLast((badge) => (badge === 'L' ? 0 : badge) <= age) ??
  'L'

/** The rating mode for Pessoa `slug`: a child (her age, #1116) starts
 * with "Classificação até" at hers, which the Dono may take away. */
export const ratingModeFor = (slug: string, childAge?: number) =>
  ratingModeHref({
    pessoa: slug,
    ...(childAge !== undefined && { classificacao: badgeForAge(childAge) }),
  })

/** The field of a film seen without a Nota: `visto.<tt…>`. */
export const seenField = (film: string) => `visto.${film}`

const FIELD = /^(nota|visto)\.(tt\d+)$/
const RATING = /^(?:[1-9]|10)$/

/** What Pronto posts: the Notas and the films seen without one, or null
 * when there is nothing or a field holds what the page never sends. */
export function parseRatingMode(
  form: RateModeInput,
): { ratings: GivenRating[]; seen: string[] } | null {
  const ratings: GivenRating[] = []
  const seen: string[] = []
  for (const [name, values] of Object.entries(form.marks)) {
    for (const value of values) {
      const [, kind, film] = FIELD.exec(name) ?? []
      const text = value.trim()
      if (kind === 'visto' && film !== undefined) seen.push(film)
      else if (kind === 'nota' && film !== undefined && RATING.test(text))
        ratings.push({ film, rating: Number(text) })
      else return null
    }
  }
  return ratings.length + seen.length === 0 ? null : { ratings, seen }
}

// The query of a Pessoa's import page, for its two routes (Meu gosto's and
// another Pessoa's `importar`).

/** Each source the import reads, as the Guia de início's "Traga o seu
 * gosto" names it (#1512): `fonte` on the import page opens its row. */
export const IMPORT_SOURCES = [
  'letterboxd',
  'trakt',
  'imdb',
  'netflix',
  'tvtime',
  'simkl',
  'csv',
] as const

export type ImportSource = (typeof IMPORT_SOURCES)[number]

const isImportSource = (value: unknown): value is ImportSource =>
  (IMPORT_SOURCES as readonly unknown[]).includes(value)

/** The import page of `path` with the row of `source` open. */
export const sourcePath = (path: string, source: ImportSource) =>
  `${path}?fonte=${source}`

/** The import page's query, as its routes keep it: what the last form
 * did (`feito`, with `novos` (a removal's Fatos out, #932), `notas`, `vistos`, `mudaram`, `mudou`,
 * `iguais`, `lista`, `fora`, Trakt's `series`, `episodios` and `semseries`
 * (the shows that did not come), and Netflix's `seriesfora` (the series
 * episodes left out)) or why not (`erro`, with the form it came from in
 * `de`), and the source row to open (`fonte`, #1512). */
export const importsSearch = (search: Record<string, unknown>) => ({
  fonte: isImportSource(search.fonte) ? search.fonte : undefined,
  feito: isImportNotice(search.feito) ? search.feito : undefined,
  erro: isImportRefusal(search.erro) ? search.erro : undefined,
  de: isImportForm(search.de) ? search.de : undefined,
  novos: countOf(search.novos),
  notas: countOf(search.notas),
  vistos: countOf(search.vistos),
  mudaram: countOf(search.mudaram),
  mudou: typeof search.mudou === 'string' ? search.mudou : undefined,
  iguais: countOf(search.iguais),
  lista: countOf(search.lista),
  fora: countOf(search.fora),
  series: countOf(search.series),
  episodios: countOf(search.episodios),
  semseries: String(search.semseries) === '1' ? 1 : undefined,
  seriesfora: countOf(search.seriesfora),
})

/** What the last form did, as the page shows it, from the query. */
export const doneOf = ({
  feito,
  novos,
  notas,
  vistos,
  mudaram,
  mudou,
  iguais,
  lista,
  fora,
  series,
  episodios,
  semseries,
  seriesfora,
}: ReturnType<typeof importsSearch>) =>
  feito && {
    notice: feito,
    facts: novos ?? 0,
    ratings: notas ?? 0,
    seen: vistos ?? 0,
    changed: mudaram ?? 0,
    changes: changesOf(mudou),
    repeated: iguais ?? 0,
    watchlist: lista ?? 0,
    outside: fora,
    shows: series,
    episodes: episodios,
    showsMissing: semseries === 1 || undefined,
    series: seriesfora,
  }

// The query of the Pessoas list (`/pessoas`), for its route and its
// screen. A Pessoa's own page has hers in `person-action.ts`.

/** Why `/pessoas` shows a refusal: the Pessoa of a form is gone
 * (`pessoa`), or the one whose CSV was asked for (`baixar`). */
export type PeopleRefusal = 'pessoa' | 'baixar'
export const isPeopleRefusal = (value: unknown): value is PeopleRefusal =>
  value === 'pessoa' || value === 'baixar'

/** What `/pessoas` says after a Pessoa was taken out (`?feito=removida`). */
export const isPeopleNotice = (value: unknown): value is 'removida' =>
  value === 'removida'
