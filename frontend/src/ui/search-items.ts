// What the top bar's box and `/buscar` say of a film or a name the
// Catálogo search found (#476), and where each leads. Code, not a piece:
// `FilmTitle` draws the title, the year and the original (#471).

import type { EntityMatch, FilmMatch, ShowMatch } from '@filmes/engine'
import { titlePath } from '#/content/paths'
import { CATALOG_SEARCH } from './catalog-search.copy'
import type { SearchAnswer } from '#/platform/catalog-search'
import type { ComboOption } from './catalog-combobox'

export type SearchItem = {
  key: string
  href: string
  /** The Brazilian title first; or the name. */
  title: string
  year: number | null
  /** The original title when it differs from `title`. */
  original: string | null
  /** The directors and the votes; or the roles. */
  meta: string
  /** A film's: the row shows its small cover (#924). */
  film?: true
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

/** "Lia Couto · 12 mil votos": what a found film's row says under the
 * title, the same in every Catálogo search (#924). */
const filmMeta = (film: FilmMatch) =>
  [film.directors.join(', '), CATALOG_SEARCH.votes(film.votes)]
    .filter((part) => part !== '')
    .join(' · ')

export function filmItem(film: FilmMatch): SearchItem {
  return {
    key: film.id,
    href: `/filme/${film.id}`,
    ...foundTitle(film),
    year: film.year,
    meta: filmMeta(film),
    film: true,
  }
}

/** "série · 5 temporadas · 2 mil votos": a found show's row, to its page
 * (`/serie/<id>`, #529), with its small cover as a film's. */
export function showItem(show: ShowMatch): SearchItem {
  return {
    key: show.id,
    href: titlePath(show.id, 'show'),
    title: show.title,
    year: show.year,
    original: null,
    meta: [
      CATALOG_SEARCH.show,
      CATALOG_SEARCH.seasons(show.seasons),
      CATALOG_SEARCH.votes(show.votes),
    ]
      .filter((part) => part !== null)
      .join(' · '),
    film: true,
  }
}

/** The kinds in the order a search shows them: films, then shows, unless a
 * show's title is the whole query and no film's is ("breaking bad"). */
export const showsFirst = (found: {
  films: ReadonlyArray<{ exact: boolean }>
  shows: ReadonlyArray<{ exact: boolean }>
}) => found.shows.some((s) => s.exact) && !found.films.some((f) => f.exact)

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

/** A found film as a combobox option. */
const filmOption = (film: FilmMatch): ComboOption<FilmMatch> => ({
  key: film.id,
  item: filmItem(film),
  value: film,
  exact: film.exact,
})

/** The films of an answer as the combobox's options. */
export const filmOptions = (answer: SearchAnswer) =>
  'found' in answer ? answer.found.films.map(filmOption) : []
