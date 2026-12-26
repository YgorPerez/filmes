import {
  GALLERY_PATH,
  galleryHref,
  gallerySearch,
  type GallerySearch,
} from './filter-query.ts'
import { SORT_LABELS } from './filter-options.ts'

// The page of a studio, a country or an original language (#3817): its address, and how it says what it has. Its
// filters are Explorar's query, without the title search, and its orders are a person's page's: the newest first,
// which the address leaves out, or the most voted.

/** Each page's first part of the address, which is also Explorar's field
 * of the same filter. */
export const FACET_PARAM = {
  studio: 'estudio',
  country: 'pais',
  language: 'idioma',
} as const

export type FacetKind = keyof typeof FACET_PARAM

export type Facet = { readonly kind: FacetKind; readonly id: string }

const isFacetKind = (value: unknown): value is FacetKind =>
  typeof value === 'string' && Object.hasOwn(FACET_PARAM, value)

/** The page a request names, or undefined. */
export function facetOf(value: unknown): Facet | undefined {
  const { kind, id } = (value ?? {}) as { kind?: unknown; id?: unknown }
  return isFacetKind(kind) && typeof id === 'string' && /^Q\d{1,12}$/.test(id)
    ? { kind, id }
    : undefined
}

export type FacetSearch = Omit<GallerySearch, 'q' | 'lista_id' | 'ordem'> & {
  readonly ordem?: 'votos'
}

/** The page's query from the address. */
export function facetSearch(search: Record<string, unknown>): FacetSearch {
  const {
    q: _title,
    lista_id: _list,
    ordem: _order,
    ...filters
  } = gallerySearch(search)
  return { ...filters, ...(search.ordem === 'votos' && { ordem: 'votos' }) }
}

/** The page's query as Explorar's, which reads its titles. */
export const facetGallery = ({
  ordem,
  ...filters
}: FacetSearch): GallerySearch =>
  ordem === 'votos' ? filters : { ...filters, ordem: 'ano' }

/** Explorar's query, from one of its filters, as the page's. */
export const facetOfGallery = ({
  ordem,
  ...filters
}: GallerySearch): FacetSearch =>
  facetSearch({ ...filters, ...(ordem === undefined && { ordem: 'votos' }) })

/** The page's address. */
export const facetHref = ({ kind, id }: Facet, search: FacetSearch = {}) =>
  galleryHref(search).replace(
    GALLERY_PATH,
    `/${FACET_PARAM[kind]}/${encodeURIComponent(id)}`,
  )

/** Explorar with the page's filter on. */
export const facetInExplore = ({ kind, id }: Facet) =>
  galleryHref({ [FACET_PARAM[kind]]: id })

/** The orders, the page's own first. */
export const facetOrders = ({ ordem, ...filters }: FacetSearch) =>
  (['ano', 'votos'] as const).map((order) => ({
    key: order,
    label: SORT_LABELS[order],
    on: order === (ordem ?? 'ano'),
    next: order === 'ano' ? filters : { ...filters, ordem: order },
  }))

/** What the whole page has. */
export interface FacetCounts {
  readonly total: number
  /** How many are Séries de TV. */
  readonly shows: number
  /** How many she has seen; null for a visitor. */
  readonly seen: number | null
}

/** "12%", never 0% with one seen nor 100% with one left. */
const shareOf = (seen: number, total: number) =>
  `${Math.min(99, Math.max(1, Math.round((seen / total) * 100)))}%`

/** "126 filmes, 12% vistos"; a visitor's says only how many. */
export function facetCount({ total, shows, seen }: FacetCounts): string {
  const only = total > 0 && shows === total
  const [one, many] = only
    ? ['série', 'séries']
    : shows > 0
      ? ['título', 'títulos']
      : ['filme', 'filmes']
  const [none, all] = only ? ['nenhuma', 'todas'] : ['nenhum', 'todos']
  const watched = only ? 'vista' : 'visto'
  if (total === 0) return 'Nenhum título'
  const count = `${total.toLocaleString('pt-BR')} ${total === 1 ? one : many}`
  if (seen === null) return count
  if (total === 1) return `${count}, ${seen === 0 ? 'não ' : ''}${watched}`
  if (seen === 0) return `${count}, ${none} ${watched}`
  if (seen === total) return `${count}, ${all} ${watched}s`
  return `${count}, ${shareOf(seen, total)} ${watched}s`
}

export const FACET_WORDS = {
  explore: 'Ver no Explorar',
  titles: 'Títulos',
  empty: 'Nenhum título aqui ainda',
  emptyHint: {
    studio: 'O Catálogo não tem um título deste estúdio.',
    country:
      'Um título fica na página do país principal dele, e nenhum do Catálogo tem este como principal.',
    language: 'O Catálogo não tem um título com este idioma original.',
  },
  filteredHint: 'Tire um filtro, ou todos para ver a página inteira.',
  unavailableTitle: 'A página não abriu',
  unavailable: 'O erro ficou registrado. Tente de novo daqui a pouco.',
  unknown: {
    studio: 'Esse estúdio não está no Catálogo',
    country: 'Esse país não está no Catálogo',
    language: 'Esse idioma não está no Catálogo',
  },
  unknownLead:
    'Nenhum título do Catálogo leva a este endereço, ou ele veio cortado.',
  home: 'Voltar a Explorar',
} as const
