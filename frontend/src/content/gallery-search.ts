// The Galeria's query (#556, map #452): every filter lives in the address,
// so a filtered Galeria is a link, and "Mais filmes" is a link to one more
// page (`paginas`), which works without the JavaScript and by keyboard.
// What the query says becomes `browseCatalog`'s request. Client-safe.

import type { BrowseRequest, BrowseSort } from '@filmes/engine'

export const GALLERY_PATH = '/galeria'

/** The most pages "Mais filmes" reaches in one address. */
export const MAX_PAGES = 20

export const GALLERY_SORTS = ['votos', 'nota', 'ano', 'titulo'] as const
export type GallerySort = (typeof GALLERY_SORTS)[number]

const SORT_OF: Readonly<Record<GallerySort, BrowseSort>> = {
  votos: 'votes',
  nota: 'rating',
  ano: 'year',
  titulo: 'title',
}

/** The query as the route keeps it: only what differs from the plain
 * Galeria (the default order, the first page). */
export type GallerySearch = {
  /** The Séries de TV (#531); films when absent. A page is of one kind. */
  readonly tipo?: 'serie'
  /** An IMDb genre as the engine names it ("Drama"). */
  readonly genero?: string
  /** Climas of `moods.toml` by name, joined by commas ("assustador,pra
   * rir"): a film of any of them (#557). */
  readonly clima?: string
  /** The first year of a decade (1990). */
  readonly decada?: number
  /** A country's Wikidata item. */
  readonly pais?: string
  /** An original language's Wikidata item. */
  readonly idioma?: string
  readonly nota?: number
  readonly votos?: number
  readonly visto?: 'sim' | 'nao'
  readonly lista?: 'sim'
  /** Streaming services by TMDB provider id, joined by commas ("8,337"):
   * a film one of them offers in Brazil (#559). */
  readonly servico?: string
  /** A curated list's Wikidata item, a key of `curated_lists.toml` (#658). */
  readonly curadoria?: string
  /** An award's Wikidata item, a key of `awards.toml`: the films that won
   * it, or with `-indicado` the ones nominated (#658). */
  readonly premio?: string
  /** Only "Os 250 de maior nota" (#658). */
  readonly maior_nota?: 'sim'
  readonly ordem?: GallerySort
  /** How many pages the grid shows, from the first. */
  readonly paginas?: number
}

/** The keys in the order a link writes them. */
const KEYS = [
  'tipo',
  'genero',
  'clima',
  'decada',
  'pais',
  'idioma',
  'nota',
  'votos',
  'visto',
  'lista',
  'servico',
  'curadoria',
  'premio',
  'maior_nota',
  'ordem',
  'paginas',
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

const item = (value: unknown) =>
  typeof value === 'string' && /^Q\d+$/.test(value) ? value : undefined

const genre = (value: unknown) =>
  typeof value === 'string' && /^[A-Za-z][A-Za-z -]{0,39}$/.test(value)
    ? value
    : undefined

const MOOD_NAME = /^[\p{L} -]{1,40}$/u

/** The Climas, from the form's one value per chip, the router's array or a
 * link's commas, each once; the engine checks them against the vocabulary
 * (the platform drops a name outside it). */
function moods(value: unknown) {
  const values = Array.isArray(value) ? value : [value]
  const names = values
    .filter((v): v is string => typeof v === 'string')
    .flatMap((v) => v.split(','))
    .map((name) => name.trim())
    .filter((name) => MOOD_NAME.test(name))
  return names.length === 0 ? undefined : [...new Set(names)].join(',')
}

/** The services, from the form's one value per chip, the router's array
 * or a link's commas: provider ids, each once. */
function services(value: unknown) {
  const values = Array.isArray(value) ? value : [value]
  const ids = values
    .map((v) => (typeof v === 'number' ? String(v) : v))
    .filter((v): v is string => typeof v === 'string')
    .flatMap((v) => v.split(','))
    .map((id) => id.trim())
    .filter((id) => /^[1-9]\d{0,8}$/.test(id))
  return ids.length === 0 ? undefined : [...new Set(ids)].join(',')
}

/** The services of the query, as provider ids. */
export const servicesOf = (search: GallerySearch): number[] =>
  search.servico === undefined ? [] : search.servico.split(',').map(Number)

/** The Climas of the query, as a list. */
export const moodsOf = (search: GallerySearch): string[] =>
  search.clima === undefined ? [] : search.clima.split(',')

/** The suffix of an award that asks for its nominees. */
const NOMINATED = '-indicado'

const award = (value: unknown) =>
  typeof value === 'string' && /^Q\d+(-indicado)?$/.test(value)
    ? value
    : undefined

/** The award of the query and whether it asks for the winners or the
 * nominees, in the engine's words. */
function awardOf(search: GallerySearch) {
  if (search.premio === undefined) return {}
  const nominated = search.premio.endsWith(NOMINATED)
  return {
    award: nominated
      ? search.premio.slice(0, -NOMINATED.length)
      : search.premio,
    awardStatus: nominated ? ('nominated' as const) : ('won' as const),
  }
}

/** The `premio` of an award's winners, or of its nominees. */
export const awardValue = (id: string, nominated: boolean) =>
  nominated ? `${id}${NOMINATED}` : id

function decade(value: unknown) {
  const n = numberOf(value)
  return n !== undefined && Number.isInteger(n) && n % 10 === 0 && n >= 1870
    ? n
    : undefined
}

function rating(value: unknown) {
  const n = numberOf(value)
  return n !== undefined && n > 0 && n <= 10 ? n : undefined
}

function votes(value: unknown) {
  const n = numberOf(value)
  return n !== undefined && Number.isInteger(n) && n > 0 ? n : undefined
}

function pages(value: unknown) {
  const n = numberOf(value)
  return n !== undefined && Number.isInteger(n) && n > 1
    ? Math.min(n, MAX_PAGES)
    : undefined
}

const sort = (value: unknown) =>
  GALLERY_SORTS.find((s) => s === value && s !== 'votos')

/** The Galeria's query from the address; a value that is not a filter's
 * is dropped, so a broken link opens the plain Galeria. */
export function gallerySearch(search: Record<string, unknown>): GallerySearch {
  const read: Record<keyof GallerySearch, unknown> = {
    tipo: search.tipo === 'serie' ? 'serie' : undefined,
    genero: genre(search.genero),
    clima: moods(search.clima),
    decada: decade(search.decada),
    pais: item(search.pais),
    idioma: item(search.idioma),
    nota: rating(search.nota),
    votos: votes(search.votos),
    visto:
      search.visto === 'sim' || search.visto === 'nao'
        ? search.visto
        : undefined,
    lista: search.lista === 'sim' ? 'sim' : undefined,
    servico: services(search.servico),
    curadoria: item(search.curadoria),
    premio: award(search.premio),
    maior_nota: search.maior_nota === 'sim' ? 'sim' : undefined,
    ordem: sort(search.ordem),
    paginas: pages(search.paginas),
  }
  return Object.fromEntries(
    Object.entries(read).filter(([, value]) => value !== undefined),
  ) as GallerySearch
}

/** `browseCatalog`'s request for the query, about the Pessoa `person`
 * (whoever looks), with no page: the platform walks the pages. */
export function browseRequestOf(
  search: GallerySearch,
  person: string,
): BrowseRequest {
  return {
    ...(search.tipo === 'serie' && { kind: 'show' as const }),
    ...(search.genero !== undefined && { genres: [search.genero] }),
    ...(search.clima !== undefined && { moods: moodsOf(search) }),
    ...(search.decada !== undefined && {
      since: search.decada,
      until: search.decada + 9,
    }),
    ...(search.pais !== undefined && { country: search.pais }),
    ...(search.idioma !== undefined && { language: search.idioma }),
    ...(search.nota !== undefined && { minRating: search.nota }),
    ...(search.votos !== undefined && { minVotes: search.votos }),
    ...((search.visto !== undefined || search.lista !== undefined) && {
      person,
    }),
    ...(search.visto !== undefined && {
      seen: search.visto === 'sim' ? 'seen' : 'unseen',
    }),
    ...(search.lista !== undefined && { onWatchlist: true }),
    ...(search.servico !== undefined && { services: servicesOf(search) }),
    ...(search.curadoria !== undefined && { curatedList: search.curadoria }),
    ...awardOf(search),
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

/** How many filters the query turns on: not the kind, the order nor the
 * page. */
export const filtersOn = (search: GallerySearch) =>
  Object.keys(search).filter(
    (key) => key !== 'tipo' && key !== 'ordem' && key !== 'paginas',
  ).length
