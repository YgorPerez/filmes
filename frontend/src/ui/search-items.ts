// What the top bar's box and `/buscar` say of a film or a name the
// Catálogo search found (#476), and where each leads. Code, not a piece:
// `FilmTitle` draws the title, the year and the original (#471).

import type { EntityMatch, FilmMatch } from '@filmes/engine'
import { CATALOG_SEARCH } from './catalog-search.copy'

export type SearchItem = {
  key: string
  href: string
  /** The Brazilian title first; or the name. */
  title: string
  year: number | null
  /** The original title when it differs from `title`. */
  original: string | null
  /** The directors; or the roles. */
  meta: string
}

/** `/buscar?q=…`, the results page of `query`. */
export const searchPath = (query: string) =>
  `/buscar?q=${encodeURIComponent(query.trim())}`

/** A search the Dono did, remembered as its text (#659). */
export const queryItem = (query: string): SearchItem => ({
  key: `q:${query.trim()}`,
  href: searchPath(query),
  title: query.trim(),
  year: null,
  original: null,
  meta: '',
})

const fold = (text: string) =>
  text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()

/** The title a found film shows, the Brazilian one first, and its
 * original when it differs: the same in every film field (#479). The
 * engine's search gives the Catálogo title, not the display one, yet. */
export function foundTitle(film: FilmMatch): {
  title: string
  original: string | null
} {
  const title = film.brTitle ?? film.title
  const original = film.originalTitle ?? film.title
  return { title, original: fold(original) === fold(title) ? null : original }
}

export function filmItem(film: FilmMatch): SearchItem {
  return {
    key: film.id,
    href: `/filme/${film.id}`,
    ...foundTitle(film),
    year: film.year,
    meta: film.directors.join(', '),
  }
}

export function nameItem(entity: EntityMatch): SearchItem {
  return {
    key: entity.id,
    href: `/nome/${entity.id}`,
    title: entity.label,
    year: null,
    original: null,
    meta: [
      entity.links.map((link) => CATALOG_SEARCH.links[link]).join(', '),
      CATALOG_SEARCH.films(entity.filmCount),
    ].join(' · '),
  }
}
