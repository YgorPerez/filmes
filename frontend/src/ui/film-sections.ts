import { CINEMA_ANCHOR } from '#/content/paths'
import type { FilmPage, FilmDetails, FilmPageViewer } from '@filmes/engine'
import { SEASONS_ANCHOR } from '#/content/person-action'
import {
  titleTabs,
  type TitleTab as SharedTab,
} from '@filmes/finder/title-page'

// The parts of a title's page an address leads to (#1175, #2975): each tab's anchor and each section's, and the tab a
// section is in. Code, not a component.

export type TitleTab = SharedTab | 'cinema'

type FilmSection =
  | 'watch'
  | 'synopsis'
  | 'why'
  | 'videos'
  | 'writeups'
  | 'outside'
  | 'news'
  | 'sagas'
  | 'details'
  | 'releases'
  | 'titles'

/** Each section's `id` on the page: the address says it in Portuguese. */
export const SECTION_IDS: Record<FilmSection, string> = {
  watch: 'onde-assistir',
  synopsis: 'sinopse',
  videos: 'videos',
  writeups: 'resenhas',
  outside: 'resenhas-trakt',
  news: 'noticias',
  sagas: 'sagas',
  details: 'ficha',
  releases: 'estreias',
  titles: 'outros-titulos',
  why: 'por-que',
}

/** The `id` of "Fatos de cada um", the sheet opened from a Session
 * (#1534): the Cartaz's card opens the sheet on it. */
export const PEOPLE_SECTION_ID = 'fatos-de-cada-um'

/** Each tab's part of the page. */
export const TAB_IDS: Record<TitleTab, string> = {
  episodes: 'episodios',
  about: 'sobre',
  cinema: CINEMA_ANCHOR,
  cast: 'elenco',
  similar: 'parecidos',
}

/** The tab `id` is in, or null for one no tab knows. An episode's is its IMDb
 * id. */
export function tabOfAnchor(id: string): TitleTab | null {
  const own = (Object.keys(TAB_IDS) as TitleTab[]).find(
    (tab) => TAB_IDS[tab] === id,
  )
  if (own) return own
  if (id === SEASONS_ANCHOR || /^tt\d+$/.test(id)) return 'episodes'
  return Object.values(SECTION_IDS).includes(id) || id === PEOPLE_SECTION_ID
    ? 'about'
    : null
}

/** The tabs `page` has, with that many Parecidos; it opens on the first. */
export function tabsOf(page: FilmPage, similar: number, cinema: boolean) {
  const tabs: TitleTab[] = titleTabs({
    kind: page.kind,
    cast: page.details.cast.length,
    similar,
  })
  if (cinema && page.kind === 'film') tabs.splice(1, 0, 'cinema')
  return tabs
}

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
  viewer !== null && (viewer.reasons.length > 0 || viewer.predicted !== null)
