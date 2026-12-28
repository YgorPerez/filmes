import type { Discovery } from './discovery'
import type { Facet, FacetCounts } from './facet-page.ts'
import { predictionOrder } from './loading.ts'
import type { Film } from './screens'

// The titles of the page of a studio, a country or a language (#3818), and of a person (#4518), in the app, as its reads
// bring them.

/** What a page of titles answers; `page` is its header. */
export type TitlesAnswer = Pick<Discovery, 'films' | 'next' | 'computing'> & {
  readonly page?: unknown
  readonly chrome?: Discovery['chrome']
}

/** What `explorar` answers `within` a page: `page` is its header, null when
 * the Catálogo does not have it, and comes with the first titles alone. */
export type FacetAnswer = Discovery & {
  readonly page?: (Facet & FacetCounts & { readonly name: string }) | null
}

export type PageTitles<A extends TitlesAnswer> = {
  /** The first answer: the header, the filters and how many titles. */
  readonly first: A
  /** Every title read so far. */
  readonly films: readonly Film[]
  /** Where the next ones start; null at the end. */
  readonly next: string | null
  /** A newer first answer in another order, which she asks for. */
  readonly offered?: A
}

export type FacetTitles = PageTitles<FacetAnswer>

/** The page opens; the Parecidos of a title (#3841) have no `page`. */
export function opened<A extends TitlesAnswer>(
  first: A,
  page = true,
): PageTitles<A> {
  // A site from before the page answers with the whole of Explorar, whose
  // titles have an order of hers.
  if (page ? first.page === undefined : first.chrome?.sort)
    throw new Error('No page of titles')
  return { first, films: first.films, next: first.next }
}

/** The next titles, under those she has. */
export function extended<A extends TitlesAnswer>(
  titles: PageTitles<A>,
  more: Pick<Discovery, 'films' | 'next'>,
): PageTitles<A> {
  const had = new Set(titles.films.map((film) => film.id))
  return {
    ...titles,
    films: [...titles.films, ...more.films.filter((film) => !had.has(film.id))],
    next: more.next,
  }
}

/** The first titles read again: the counts and the marks at once. Another
 * order waits, so no card moves under her finger. */
export function refreshed<A extends TitlesAnswer>(
  titles: PageTitles<A>,
  now: A,
): PageTitles<A> {
  const shown = titles.films.slice(0, titles.first.films.length)
  const { offered } = predictionOrder({ ...titles.first, films: shown }, now)
  if (offered)
    return {
      ...titles,
      first: { ...titles.first, page: now.page },
      offered: now,
    }
  return {
    first: now,
    films: [...now.films, ...titles.films.slice(shown.length)],
    next: titles.films.length > shown.length ? titles.next : now.next,
  }
}

/** What Filtros opens over: the answer to the filters that are on; when that
 * did not come, the last one, whose choices hold for them and whose count does
 * not. */
export const filteredOver = <T extends Discovery>({
  titles,
  last,
  failed,
}: {
  titles: { readonly first: T } | undefined
  last: T | undefined
  failed: boolean
}): T | undefined =>
  titles?.first ?? (failed && last ? { ...last, total: null } : undefined)
