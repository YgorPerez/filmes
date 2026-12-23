import type { FilmPage, FilmDetails, FilmPageViewer } from '@filmes/engine'
import { hasDetails } from './ficha-words'

// The sections of a title's page that its shortcuts lead to (#1175): each one's anchor, and which of them a page has.
// Code, not a component.

/** The anchors, in the order the shortcuts show them. */
const FILM_SECTIONS = ['watch', 'synopsis', 'why', 'cast', 'details'] as const

export type FilmSection = (typeof FILM_SECTIONS)[number]

/** Each section's `id` on the page: the address says it in Portuguese. */
export const SECTION_IDS: Record<FilmSection, string> = {
  watch: 'onde-assistir',
  synopsis: 'sinopse',
  cast: 'elenco',
  details: 'ficha',
  why: 'por-que',
}

/** The `id` of "Fatos de cada um", the sheet opened from a Session
 * (#1534): the Cartaz's card opens the sheet on it. */
export const PEOPLE_SECTION_ID = 'fatos-de-cada-um'

/** A section a shortcut scrolls to stops under the bar that stays at the
 * top from 900px. */
export const SECTION_SCROLL = 'scroll-mt-4 min-[900px]:scroll-mt-20'

// The Tag Genome's tags that name a prize or a list (`config/tag_labels.toml`): on a page with "Prêmios e listas",
// the Ficha leaves them to it (#1297).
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

export const hasWhy = (
  viewer: FilmPageViewer | null,
): viewer is FilmPageViewer =>
  viewer !== null && (viewer.lines.length > 0 || viewer.predicted !== null)

/** The sections `page` has, so no shortcut leads nowhere. */
export const sectionsOf = (page: FilmPage): FilmSection[] => {
  const has: Record<FilmSection, boolean> = {
    watch: true,
    synopsis: Boolean(page.synopsis),
    cast: page.details.cast.length > 0,
    details: hasDetails(fichaOf(page)),
    why: hasWhy(page.viewer),
  }
  return FILM_SECTIONS.filter((section) => has[section])
}
