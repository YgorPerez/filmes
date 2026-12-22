import {
  LIST_GROUPS,
  INDIVIDUAL_FILTERS,
  GALLERY_PARAMS,
  GALLERY_AGE_RATINGS,
  filterPair,
} from './filter-fields.ts'

type ListFilterField = (typeof LIST_GROUPS)[number]

/** The fields of each group: what it includes and what it excludes. */
export type ListParams = Readonly<
  Record<
    ListFilterField,
    { readonly include: string; readonly exclude: string }
  >
>

export const SESSION_PARAMS: ListParams = {
  ...GALLERY_PARAMS,
  moods: { include: 'so-climas', exclude: 'sem-climas' },
  tags: { include: 'so-tags', exclude: 'sem-tags' },
  languages: filterPair('idioma-original'),
  services: filterPair('streaming'),
}

const QID = /^Q\d+$/

/** The shape of a value of each group; the engine checks the rest (a
 * Clima or a tag outside the vocabulary). An award may end in `-indicado`:
 * the Galeria's links of its nominees (#658). */
const VALID: Readonly<Record<ListFilterField, (value: string) => boolean>> = {
  genres: (v) => /^[A-Za-z][A-Za-z -]{0,39}$/.test(v),
  moods: (v) => /^[\p{L} -]{1,40}$/u.test(v),
  tags: (v) => v.length <= 60 && /\S/.test(v),
  countries: (v) => QID.test(v),
  languages: (v) => QID.test(v),
  people: (v) => QID.test(v),
  sagas: (v) => QID.test(v),
  composers: (v) => QID.test(v),
  studios: (v) => QID.test(v),
  curatedLists: (v) => QID.test(v),
  awards: (v) => /^Q\d+(-indicado)?$/.test(v),
  decades: (v) =>
    /^\d{4}$/.test(v) && Number(v) % 10 === 0 && Number(v) >= 1870,
  services: (v) => /^[1-9]\d{0,8}$/.test(v),
}

/** The values of one field, from a form's repeated field, the router's
 * array or a link's commas: each trimmed, of the group's shape, once. */
function readValues(value: unknown, group: ListFilterField): string[] {
  const values = Array.isArray(value) ? value : [value]
  const read = values
    .map((v) => (typeof v === 'number' ? String(v) : v))
    .filter((v): v is string => typeof v === 'string')
    .flatMap((v) => v.split(','))
    .map((v) => v.trim())
    .filter((v) => v !== '' && VALID[group](v))
  return [...new Set(read)]
}

/** The sheet's state: per group, per value, included or excluded. */
export type ListState = Readonly<
  Record<string, Readonly<Record<string, 'include' | 'exclude'>>>
>

/** The plain form's three-way field of one value (#1294): the group's
 * include field, `~` and the value, as `genero~Drama`. A radio group per
 * value, so `TRI.include` (`so`), `TRI.exclude` (`sem`) or empty, "tanto
 * faz"; a value she never touched sends nothing. */
export const triName = (params: ListParams, group: ListFilterField) =>
  `${params[group].include}~`

export const TRI = { include: 'so', exclude: 'sem' } as const

/** The last word of a field, a form's repeated one as its last value. */
const lastOf = (value: unknown): unknown =>
  Array.isArray(value) ? value.at(-1) : value

/** The three-way fields of `group` in `source` over `values`: each one
 * sets its value, empty takes it out. */
function readTri(
  source: Readonly<Record<string, unknown>>,
  prefix: string,
  group: ListFilterField,
  values: Record<string, 'include' | 'exclude'>,
) {
  for (const [key, raw] of Object.entries(source)) {
    if (!key.startsWith(prefix)) continue
    const value = key.slice(prefix.length).trim()
    if (!VALID[group](value)) continue
    const said = lastOf(raw)
    if (said === TRI.include) values[value] = 'include'
    else if (said === TRI.exclude) values[value] = 'exclude'
    else delete values[value]
  }
}

/** The state the fields of `source` say (an address's query, or a form's
 * fields as `fieldsOf` reads them); a value both included and excluded is
 * excluded, and a three-way field (`triName`) says last. */
export function listStateOf(
  source: Readonly<Record<string, unknown>>,
  params: ListParams,
): ListState {
  const state: Record<string, Record<string, 'include' | 'exclude'>> = {}
  for (const group of LIST_GROUPS) {
    const values: Record<string, 'include' | 'exclude'> = {}
    for (const v of readValues(source[params[group].include], group))
      values[v] = 'include'
    for (const v of readValues(source[params[group].exclude], group))
      values[v] = 'exclude'
    readTri(source, triName(params, group), group, values)
    if (Object.keys(values).length > 0) state[group] = values
  }
  return state
}

export const sideOf = (
  state: ListState,
  group: string,
  side: 'include' | 'exclude',
): string[] =>
  Object.entries(state[group] ?? {})
    .filter(([, s]) => s === side)
    .map(([value]) => value)

/** The fields of the state, each a comma list, for an address: only the
 * fields with a value. */
function listQueryOf(
  state: ListState,
  params: ListParams,
): Record<string, string> {
  const query: Record<string, string> = {}
  for (const group of LIST_GROUPS)
    for (const side of ['include', 'exclude'] as const) {
      const values = sideOf(state, group, side)
      if (values.length > 0) query[params[group][side]] = values.join(',')
    }
  return query
}

/** The fields of the state as a form posts them: one per value. */
export function listFieldsOf(
  state: ListState,
  params: ListParams,
): ReadonlyArray<readonly [string, string]> {
  return LIST_GROUPS.flatMap((group) =>
    (['include', 'exclude'] as const).flatMap((side) =>
      sideOf(state, group, side).map(
        (value) => [params[group][side], value] as const,
      ),
    ),
  )
}

// The Galeria's query (#556, map #452): every filter lives in the address, so a filtered Galeria is a link. The pages
// are not in it: the app adds them as the grid scrolls (#894). What the query says becomes `browseCatalog`'s request.
// Client-safe.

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
export type GallerySort = (typeof GALLERY_SORTS)[number]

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
  /** Films, Séries de TV (#531) or Anime (#2713); every kind when absent
   * (Todos). */
  readonly tipo?: GalleryKind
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

export type GalleryAgeRating = (typeof GALLERY_AGE_RATINGS)[number]

const ageRating = (value: unknown) =>
  GALLERY_AGE_RATINGS.find((badge) => String(badge) === String(value))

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

/** Explorar's kinds besides Todos, the default (#2713), in the order the
 * choice shows them after it. */
export const GALLERY_KINDS = ['filme', 'serie', 'anime'] as const
export type GalleryKind = (typeof GALLERY_KINDS)[number]

/** The engine's kind of the browse for the query's: every kind when it
 * names none. */
export const browseKindOf = (
  tipo: GalleryKind | undefined,
): 'all' | 'film' | 'show' | 'anime' =>
  tipo === undefined
    ? 'all'
    : tipo === 'filme'
      ? 'film'
      : tipo === 'serie'
        ? 'show'
        : 'anime'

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
    tipo: GALLERY_KINDS.find((kind) => kind === search.tipo),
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

/** Shared discovery never opens a personal list by id. Group results use
 * Session filters, even if the request still carries individual fields. */
export function discoverySearch(filters: Record<string, unknown>) {
  const { lista_id: _, ...shared } = filters
  if (!shared.grupo) return gallerySearch(shared)
  for (const field of INDIVIDUAL_FILTERS) delete shared[field]
  delete shared.visto
  return gallerySearch(shared)
}

/** The orders a visitor has: all but the Nota prevista. */
export const VISITOR_SORTS = GALLERY_SORTS.filter((sort) => sort !== 'prevista')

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
