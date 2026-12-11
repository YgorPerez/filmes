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

/** The `id` of "Fatos de cada um", the sheet opened from a Session
 * (#1534): the Cartaz's card opens the sheet on it. */
export const PEOPLE_SECTION_ID = 'fatos-de-cada-um'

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

// The Tag Genome's tags that name a prize or a list (`config/tag_labels.toml`):
// on a page with "Prêmios e listas", the Ficha leaves them to it (#1297).
const DISTINCTION_TAG = /^(oscar\b|golden palm|saturn award|criterion)/

/** The Ficha técnica the page shows: without the tags that repeat its
 * "Prêmios e listas". */
export const fichaOf = (page: FilmPage): FilmDetails =>
  page.awards.length + page.curatedLists.length === 0
    ? page.details
    : {
        ...page.details,
        tags: page.details.tags.filter(({ tag }) => !DISTINCTION_TAG.test(tag)),
      }

/** The sections `page` has, so no shortcut leads nowhere. */
export const sectionsOf = (
  page: FilmPage,
  providers: unknown,
): FilmSection[] => {
  const has: Record<FilmSection, boolean> = {
    watch: providers != null,
    synopsis: Boolean(page.synopsis),
    details: hasDetails(fichaOf(page)),
    why: page.viewer !== null,
  }
  return FILM_SECTIONS.filter((section) => has[section])
}
