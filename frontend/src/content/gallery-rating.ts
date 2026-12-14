import { rateModeInput, type RateModeInput } from './taste-inputs'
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

import {
  GALLERY_AGE_RATINGS,
  galleryHref,
  gallerySearch,
  type GalleryAgeRating,
  type GallerySearch,
} from './gallery-search'
import { writtenCount, type GivenRating } from './rating-form'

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
  source: FormData | RateModeInput,
): { ratings: GivenRating[]; seen: string[] } | null {
  if (
    source instanceof FormData &&
    [...source.values()].some((value) => typeof value !== 'string')
  )
    return null
  const form = source instanceof FormData ? rateModeInput.read(source) : source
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
