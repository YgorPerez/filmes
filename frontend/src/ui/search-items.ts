// What the top bar's box and `/buscar` say of a film or a name the
// Catálogo search found (#476), and where each leads. Code, not a piece.

import type { EntityMatch, FilmMatch } from '@filmes/engine'
import { CATALOG_SEARCH } from './catalog-search.copy'

export type SearchItem = {
  key: string
  href: string
  /** The Brazilian title first, with the year; or the name. */
  title: string
  /** The original title when it differs, the directors; or the roles. */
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
  meta: '',
})

const fold = (text: string) =>
  text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()

export function filmItem(film: FilmMatch): SearchItem {
  const shown = film.brTitle ?? film.title
  const original = film.originalTitle ?? film.title
  return {
    key: film.id,
    href: `/filme/${film.id}`,
    title: film.year === null ? shown : `${shown} (${film.year})`,
    meta: [
      fold(original) === fold(shown) ? '' : original,
      film.directors.join(', '),
    ]
      .filter((part) => part !== '')
      .join(' · '),
  }
}

export function nameItem(entity: EntityMatch): SearchItem {
  return {
    key: entity.id,
    href: `/nome/${entity.id}`,
    title: entity.label,
    meta: [
      entity.links.map((link) => CATALOG_SEARCH.links[link]).join(', '),
      CATALOG_SEARCH.films(entity.filmCount),
    ].join(' · '),
  }
}
