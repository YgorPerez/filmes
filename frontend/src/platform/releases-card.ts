import {
  RELEASES_PATH,
  listOf,
  releasesHref,
  visitorReleasesSearch,
  type ReleasesSearch,
} from '#/content/paths'
import { listed } from '#/ui/dates'
import { mosaicPreview, type MosaicPreview } from './mosaic-card'
import { appVisitorReleases, type ReleasesPage } from './open-releases'

// The Lançamentos' link preview (#2065, map #2059): a shared `/lancamentos` link shows the first posters of Nos
// cinemas under "Nos cinemas agora", read as a visitor reads the page (`appVisitorReleases`, kept 10 minutes), with
// the genres and the order a visitor has. The card route `/cartao/lancamentos.jpg` takes the page's query. Server
// only.

/** The card route's path. */
const CARD_PATH = '/cartao/lancamentos.jpg'

const IN_CINEMAS = 'Nos cinemas agora'

const number = (n: number) => n.toLocaleString('pt-BR')

/** "12 filmes em cartaz", "1 filme em cartaz". */
const countOf = (n: number) => `${number(n)} ${n === 1 ? 'filme' : 'filmes'}`

/** The Lançamentos' preview for `search`, from the page a visitor reads:
 * the posters of what is in cinemas (a date on Today or before), in the
 * page's order. */
export function releasesPreview(
  search: ReleasesSearch,
  page: ReleasesPage,
): MosaicPreview {
  const asked = visitorReleasesSearch(search)
  const genres = listOf(asked.genero)
  const now = page.items.filter((item) => item.date <= page.today)
  const title =
    genres.length === 0 ? IN_CINEMAS : `${listed(genres)} nos cinemas agora`
  const order =
    asked.ordem === 'data' ? 'por data de estreia' : 'dos mais populares'
  return mosaicPreview({
    path: `${CARD_PATH}${releasesHref(asked).slice(RELEASES_PATH.length)}`,
    title,
    description:
      genres.length === 0
        ? 'Os filmes nos cinemas do Brasil e os que estreiam nos próximos três meses, no Finder.'
        : `${countOf(now.length)} de ${listed(genres)} nos cinemas do Brasil, e os que estreiam nos próximos três meses, no Finder.`,
    subtitle: `${countOf(now.length)} em cartaz, ${order}`,
    films: now.map((item) => ({
      id: item.filmId ?? `tmdb:${item.tmdbId}`,
      title: item.title,
      poster: item.poster,
    })),
  })
}

/** The page's address as a visitor reads it, for `og:url`. */
export const releasesPath = (search: ReleasesSearch) =>
  releasesHref(visitorReleasesSearch(search))

/** The Lançamentos' preview as a visitor reads them, or null when the
 * engine cannot run here. */
export async function appReleasesPreview(
  search: ReleasesSearch,
): Promise<MosaicPreview | null> {
  const page = await appVisitorReleases(search)
  return page === null ? null : releasesPreview(search, page)
}
