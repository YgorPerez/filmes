import {
  filmCovers,
  filmPage,
  firstSentence,
  titleWord,
  type FacetPage,
  type FacetRef,
  type FilmPage,
} from '@filmes/engine'
import { childRating, type Who } from './child-profile'
import { linkPreview, type CardImage, type Meta } from '#/ui/link-preview'
import type { TitleCardShows } from '#/ui/ds/title-link-card'
import { appEngine, logEngineError } from './engine'
import { fullCrewView } from './full-crew'
import { facetHeader } from './facet-header'
import { titlesElsewhere } from './other-titles'
import { videosBesides } from './other-videos'
import { releasesEverywhere } from './title-page'

// The link preview of a film's and a series' page (#1995, map #1993, ADR 0015): its title, description and card,
// from the Catálogo's part of `filmPage` alone. The page's `head` builds it from what its loader read, and the card's
// route and `/entrar?voltar=` read the title as a visitor, with no Conta: nothing of a Pessoa goes in, so a logged-in
// request gives the same tags as a bot's. Server only.

/** A title's preview: what `linkPreview` writes, and the card it draws. */
export interface TitlePreview {
  readonly title: string
  readonly description: string
  readonly card: CardImage & { readonly shows: TitleCardShows }
}

/** What the card and the description say. */
const COPY = {
  imdb: (rating: string) => `${rating} IMDb`,
  imdbWords: (rating: string) => `${rating} no IMDb`,
  directors: (names: readonly string[]) =>
    `Direção de ${names.length === 1 ? names[0] : `${names[0]} e ${names[1]}`}`,
  years: (from: number, to: number | null) => `${from}–${to ?? ''}`,
  seasons: (n: number) => (n === 1 ? '1 temporada' : `${n} temporadas`),
  film: 'Um filme no Finder',
  show: 'Uma série no Finder',
  anime: 'Um anime no Finder',
} as const

/** Bump when the drawing changes and the data does not. */
const REVISION = 1

/** The Catálogo's part of a title's page; the viewer is never read. */
type Catalog = Omit<FilmPage, 'viewer'>

/** The year, or a series' years. */
const when = (page: Catalog) =>
  page.year === null
    ? null
    : page.kind === 'show'
      ? COPY.years(page.year, page.endYear)
      : String(page.year)

/** The title's preview, from the Catálogo's part of its page. */
export function titlePreview(page: Catalog): TitlePreview {
  const credit =
    page.directors.length === 0
      ? null
      : COPY.directors(page.directors.slice(0, 2).map((d) => d.name))
  const year = when(page)
  const anime = page.anime ? titleWord(page) : null
  const facts =
    page.kind === 'show'
      ? [
          anime,
          year,
          page.seasons.length > 0 ? COPY.seasons(page.seasons.length) : null,
        ]
      : [anime, year, page.duration]
  const sentence =
    page.synopsisLanguage === 'pt' ? firstSentence(page.synopsis) : null
  const known = [
    year,
    credit,
    page.imdbRatingText && COPY.imdbWords(page.imdbRatingText),
  ].filter(Boolean)
  const description =
    sentence?.trim() ||
    (known.length > 0
      ? [...(anime ? [anime] : []), ...known].join(' · ')
      : COPY[page.anime ? 'anime' : page.kind])
  const kind = page.kind === 'show' ? 'serie' : 'filme'
  return {
    title: page.title,
    description,
    card: {
      path: `/cartao/${kind}/${page.id}.jpg`,
      shows: {
        revision: REVISION,
        title: page.title,
        originalTitle: page.originalTitle,
        facts: facts.filter((fact): fact is string => fact !== null),
        ageRating: page.details.ageRating,
        imdb: page.imdbRatingText && COPY.imdb(page.imdbRatingText),
        credit,
        poster: page.poster,
        label: `${page.title}: ${description}`,
      },
    },
  }
}

/** A title's preview as a visitor reads it (no viewer, no Conta);
 * `'unknown'` out of the Catálogo, null when the engine failed (logged). */
export async function appTitlePreview(
  id: string,
): Promise<TitlePreview | 'unknown' | null> {
  const outcome = await appEngine().run(filmPage({ id }))
  if (outcome.exitCode === 0) return titlePreview(outcome.output)
  if (outcome.output.error.code === 'unknown_target') return 'unknown'
  logEngineError(outcome)
  return null
}

/** An IMDb id, the only one a card's address takes. */
const TITLE_ID = /^tt\d{1,12}$/

/** The response of `/cartao/filme/<id>.jpg` and `/cartao/serie/<id>.jpg`:
 * the title's card, or the default card for an id that is no title. */
export async function titleCardResponse(
  request: Request,
  id: string,
): Promise<Response> {
  const [{ cardResponse, defaultCardResponse }, { TitleLinkCard }] =
    await Promise.all([
      import('./card-image'),
      import('#/ui/ds/title-link-card'),
    ])
  const preview = TITLE_ID.test(id) ? await appTitlePreview(id) : 'unknown'
  if (preview === 'unknown' || preview === null)
    return defaultCardResponse(request)
  return cardResponse(request, {
    card: preview.card,
    component: TitleLinkCard,
    props: preview.card.shows,
  })
}

/** The header of the page of a studio, a country or a language (#3817), as
 * `owner` or a visitor sees it, within the limit of a child whose profile
 * someone else opened; `unknown` when the Catálogo does not have it, null
 * when the engine failed (logged). No link preview: it is here because few
 * files import this module (`film-page.ts` is at the fan-in limit). */
export async function appFacetPage(
  facet: FacetRef,
  owner: Who,
): Promise<FacetPage | 'unknown' | null> {
  const engine = appEngine()
  const maxAgeRating = await childRating(engine, owner)
  return facetHeader(engine, facet, owner?.person, maxAgeRating, logEngineError)
}

/** A page's tags from a preview its server function built as a visitor
 * reads it (`linkPreview`); none where a visitor sees nothing there, so the
 * site's defaults stay (the Perfil and the Lista, #1999). */
export const previewTags = (
  origin: string,
  path: string,
  preview: Omit<Parameters<typeof linkPreview>[0], 'origin' | 'path'> | null,
): readonly Meta[] =>
  preview === null ? [] : linkPreview({ origin, path, ...preview })

/** Everyone who worked on title `id` (#3814), for its page on the site: also
 * the Catálogo's part alone. Null when it cannot be read. */
export async function appFullCrew(id: string) {
  const crew = await fullCrewView(appEngine(), id, logEngineError)
  return crew === 'unknown' ? null : crew
}

/** The videos of title `id` besides its trailer (#3838), for its page on the
 * site. Null when they cannot be read. */
export async function appOtherVideos(id: string) {
  const videos = await videosBesides(appEngine(), id, logEngineError)
  return videos === 'unknown' ? null : videos
}

/** When film `id` opens in every country (#3812), for its page on the site: also
 * the Catálogo's part alone. Null when it cannot be read. */
export async function appFilmReleases(id: string) {
  const releases = await releasesEverywhere(appEngine(), id, logEngineError)
  return releases === 'unknown' ? null : releases
}

/** The names of title `id` in other countries (#3815), for its page on the
 * site. Null when they cannot be read. */
export async function appOtherTitles(id: string) {
  const titles = await titlesElsewhere(appEngine(), id, logEngineError)
  return titles === 'unknown' ? null : titles
}

// The posters of the films a Catálogo search found (#924), for the small cover of each result row. Server only.

/** The posters of `films` by id; none where TMDB has none or fails. */
export async function appSearchCovers(
  films: readonly string[],
): Promise<Readonly<Record<string, string | null>>> {
  const covers = await appEngine().run(filmCovers({ films }))
  return covers.exitCode === 0 ? covers.output : {}
}
