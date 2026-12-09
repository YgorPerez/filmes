// The sections of a title's page that its shortcuts lead to (#1175): each
// one's anchor, and which of them a page has. Code, not a component.
import type { FilmCrew, FilmDetails, FilmPage } from '@filmes/engine'

/** The anchors, in the order the shortcuts show them. */
const FILM_SECTIONS = ['watch', 'synopsis', 'details', 'why'] as const

export type FilmSection = (typeof FILM_SECTIONS)[number]

/** Each section's `id` on the page: the address says it in Portuguese. */
export const SECTION_IDS: Record<FilmSection, string> = {
  watch: 'onde-assistir',
  synopsis: 'sinopse',
  details: 'ficha',
  why: 'por-que',
}

/** A section a shortcut scrolls to stops under the bar that stays at the
 * top from 900px. */
export const SECTION_SCROLL = 'scroll-mt-4 min-[900px]:scroll-mt-20'

/** The crew the Ficha técnica shows, in its order. */
export const CREW_ROLES: ReadonlyArray<keyof FilmCrew> = [
  'director',
  'writer',
  'cinematography',
  'producer',
  'music',
]

/** Whether the Ficha técnica has anything to show. */
export const hasDetails = (details: FilmDetails) =>
  Boolean(details.runtime || details.ageRating) ||
  [
    details.countries,
    details.originalLanguages,
    details.studios,
    details.distributors,
    details.cast,
    details.tags,
    ...CREW_ROLES.map((role) => details.crew[role]),
  ].some((list) => list.length > 0)

/** The sections `page` has, so no shortcut leads nowhere. */
export const sectionsOf = (
  page: FilmPage,
  providers: unknown,
): FilmSection[] => {
  const has: Record<FilmSection, boolean> = {
    watch: providers != null,
    synopsis: Boolean(page.synopsis),
    details: hasDetails(page.details),
    why: page.viewer !== null,
  }
  return FILM_SECTIONS.filter((section) => has[section])
}
