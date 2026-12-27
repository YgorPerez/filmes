import {
  listOf,
  releasesHref,
  releasesQuery,
  visitorReleasesSearch,
  type ReleasesSearch,
} from '#/content/paths'
import { listed } from '#/ui/dates'
import { singleKind } from '@filmes/finder/kind-choices'
import { mosaicPreview, type MosaicPreview } from './mosaic-card'
import type { ReleasesPage } from './open-releases'

// The Lançamentos' link preview (#2065, map #2059): a shared `/lancamentos` link shows the first posters of what has
// opened, under "Nos cinemas agora" with films alone and "Já estreou" otherwise (#4084), from the page a visitor reads (`releasesPage` in `content/gallery.ts`, kept 10
// minutes), with the kinds, the genres and the order a visitor has. The card route `/cartao/lancamentos.jpg` takes the page's
// query. Server only.

/** The card route's path. */
const CARD_PATH = '/cartao/lancamentos.jpg'

/** The card's address for the query's words. */
const cardPath = (words: string) =>
  words === '' ? CARD_PATH : `${CARD_PATH}?${words}`

const number = (n: number) => n.toLocaleString('pt-BR')

const counted = (n: number, one: string, many: string) =>
  `${number(n)} ${n === 1 ? one : many}`

/** The words of the page's kinds (#4084), `of` its genres ("Drama e
 * Terror") when it has any. */
const FILM_WORDS = {
  title: (of?: string) =>
    of === undefined ? 'Nos cinemas agora' : `${of} nos cinemas agora`,
  lead: (n: number, of?: string) =>
    `${of === undefined ? 'Os filmes' : `${counted(n, 'filme', 'filmes')} de ${of}`} nos cinemas do Brasil${of === undefined ? '' : ','} e os que estreiam`,
  count: (n: number) => `${counted(n, 'filme', 'filmes')} em cartaz`,
}
const SHOW_WORDS: typeof FILM_WORDS = {
  title: (of) =>
    of === undefined ? 'Séries que já estrearam' : `Séries de ${of}`,
  lead: (n, of) =>
    `${of === undefined ? 'As séries' : `${counted(n, 'série', 'séries')} de ${of}`} que acabaram de estrear e as que estreiam`,
  count: (n) => counted(n, 'série já estreou', 'séries já estrearam'),
}
const TITLE_WORDS: typeof FILM_WORDS = {
  title: (of) => (of === undefined ? 'Já estreou' : `Lançamentos de ${of}`),
  lead: (n, of) =>
    `${of === undefined ? 'Os filmes e as séries' : `${counted(n, 'título', 'títulos')} de ${of}`} que acabaram de estrear e os que estreiam`,
  count: (n) => counted(n, 'título já estreou', 'títulos já estrearam'),
}

const wordsOf = (search: ReleasesSearch) => {
  const kind = search.onde === 'cinema' ? 'filme' : singleKind(search)
  if (kind === 'filme') return FILM_WORDS
  return kind === 'serie' ? SHOW_WORDS : TITLE_WORDS
}

/** The Lançamentos' preview for `search`, from the page a visitor reads:
 * the posters of what has opened (a date on Today or before), in the
 * page's order. */
export function releasesPreview(
  search: ReleasesSearch,
  page: ReleasesPage,
): MosaicPreview {
  const asked = visitorReleasesSearch(search)
  const genres = listOf(asked.genero)
  const now = page.items.filter((item) => item.date <= page.today)
  const words = wordsOf(asked)
  const of = genres.length === 0 ? undefined : listed(genres)
  const order =
    asked.ordem === 'data' ? 'por data de estreia' : 'dos mais populares'
  return mosaicPreview({
    path: cardPath(releasesQuery(asked)),
    title: words.title(of),
    description: `${words.lead(now.length, of)} nos próximos três meses, no Finder.`,
    subtitle: `${words.count(now.length)}, ${order}`,
    films: now.map((item) => ({
      id: item.filmId ?? `tmdb:${item.kind}:${item.tmdbId}`,
      title: item.title,
      poster: item.poster,
    })),
  })
}

/** The page's address as a visitor reads it, for `og:url`. */
export const releasesPath = (search: ReleasesSearch) =>
  releasesHref(visitorReleasesSearch(search))
