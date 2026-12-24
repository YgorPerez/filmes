import type { StatsKind } from '@filmes/finder/stats-kind'
import type {
  HistoryItem,
  PublicYearInReview,
  StatsValues,
} from '@filmes/engine'
import {
  publicYearInReviewImagePath,
  publicYearInReviewPath,
} from '#/content/paths'
import { starsLabel, starsText } from '@filmes/finder/stars'
import { linkPreview, type CardImage, type Meta } from './link-preview'
import { yearInReviewTitle } from './page-pending'

// The link preview of one watch of a Pessoa's Histórico (#2000, map #1993), the page the old Diário entry's address
// opens (`/u/<handle>/historico/<id>`, #1744): the film's poster, "Ana viu A Chegada" ("reviu" for a Reprise) and her
// Nota when there is one. Never what she wrote about it, with or without a Spoiler (ADR 0015). The server builds it
// from the watch as a visitor reads it, with no Conta (`platform/history-card.ts`): a "só eu" watch, a closed Perfil,
// a Bloqueio or an Oculto mark is no preview, and the page keeps the default card. The page's head only writes it.
// Her Retrospectiva's preview (#628) lives here too, one module of her pages' previews: few files import the helper.

/** Bump when the drawing changes and the data does not. */
const REVISION = 2

/** What the card draws, as plain data: its hash is the image's `v`. */
export interface HistoryCardShows {
  readonly revision: number
  /** "Ana viu", "Ana reviu". */
  readonly who: string
  readonly title: string
  readonly year: number | null
  /** "4", beside its star, or null without a Nota. */
  readonly rating: string | null
  /** TMDB's poster, or null: the spine with the initial. */
  readonly poster: string | null
  /** What the screen reader hears: the title and the description. */
  readonly label: string
}

/** The watch's preview: what `linkPreview` takes. */
export interface HistoryPreview {
  readonly path: string
  readonly title: string
  readonly description: string
  readonly card: CardImage & { readonly shows: HistoryCardShows }
}

/** What the page read, as a visitor: her name and the watch. */
export interface HistoryWatchRead {
  readonly author: { readonly handle: string; readonly name: string }
  readonly watch: HistoryItem
  /** The page's poster (w185), null where TMDB has none. */
  readonly cover: string | null
}

/** The watch's page: by the Diário entry it was, else its own id
 * (`watchPagePath` of `content/person-action.ts`). */
const pagePath = (handle: string, watch: HistoryItem) =>
  `/u/${encodeURIComponent(handle)}/historico/${encodeURIComponent(
    watch.target.startsWith('diary:')
      ? watch.target.slice('diary:'.length)
      : watch.id,
  )}`

/** The watch's preview; null for one a visitor may not read in full. */
export function historyPreview({
  author,
  watch,
  cover,
}: HistoryWatchRead): HistoryPreview | null {
  if (watch.visibility !== 'public' || watch.hidden) return null
  const who = `${author.name} ${watch.rewatch ? 'reviu' : 'viu'}`
  const title = `${who} ${watch.title}`
  const film =
    watch.year === null ? watch.title : `${watch.title} (${watch.year})`
  const { rating } = watch
  const description = `${rating === null ? '' : `${starsLabel(rating)} · `}${film} no Diário de ${author.name}`
  const id = new URLSearchParams({ pessoa: author.handle, id: watch.id })
  return {
    path: pagePath(author.handle, watch),
    title,
    description,
    card: {
      path: `/cartao/historico.jpg?${id.toString()}`,
      shows: {
        revision: REVISION,
        who,
        title: watch.title,
        year: watch.year,
        rating: rating === null ? null : starsText(rating),
        poster: cover ? cover.replace('/w185/', '/w342/') : null,
        label: `${title}: ${description}`,
      },
    },
  }
}

/** The page's tags (`linkPreview`), with its tab's title; `origin` is the
 * site's. */
export const historyPreviewMeta = (origin: string, preview: HistoryPreview) =>
  linkPreview({ origin, ...preview, tab: `${preview.title} · Finder` })

// Her Retrospectiva (#2000): its own PNG (#628), which keeps its address and its type, with the title, a description
// of her year, the page's `og:url` and the alt, through the same helper as every card. Her Retrospectiva is already
// what her Perfil shows anyone (#627). The page's loader builds it.

const counted = (n: number, one: string, many: string) =>
  `${n.toLocaleString('pt-BR')} ${n === 1 ? one : many}`

type YearValues = Pick<StatsValues, 'minutes' | 'titles' | 'numbers'>

const NOTHING: Readonly<Record<StatsKind, string>> = {
  all: 'Nenhum título',
  films: 'Nenhum filme',
  shows: 'Nenhuma série',
  anime: 'Nenhum anime',
}

/** "12 filmes, 3 séries e 20 horas em 2025, no Finder", what the kind
 * counts (#3324). */
const yearText = (year: number, kind: StatsKind, values: YearValues) => {
  const numberOf = (key: string, one: string, many: string) => {
    const found = values.numbers.find((number) => number.key === key)
    return found && found.value > 0 ? [counted(found.value, one, many)] : []
  }
  const hours = Math.round(values.minutes / 60)
  const parts = [
    ...(kind === 'anime'
      ? [counted(values.titles, 'anime', 'animes')]
      : [
          ...numberOf('films', 'filme', 'filmes'),
          ...numberOf('shows', 'série', 'séries'),
        ]),
    ...(kind === 'shows' ? numberOf('episodes', 'episódio', 'episódios') : []),
    ...(hours > 0 ? [counted(hours, 'hora', 'horas')] : []),
  ]
  const told = values.titles === 0 ? NOTHING[kind] : LIST.format(parts)
  return `${told} em ${year}, no Finder`
}

const LIST = new Intl.ListFormat('pt-BR')

/** The page's tags (`linkPreview`), with its PNG in place of a card's
 * JPEG (the root's helper stays as small as it is, in every page's
 * chunk); `origin` is the site's. Its url has the kind: a preview reads the
 * page there again. */
export const yearReviewPreviewMeta = (
  origin: string,
  review: Pick<PublicYearInReview, 'handle' | 'name' | 'year'>,
  kind: StatsKind,
  values: YearValues,
): readonly Meta[] => {
  const { handle, name, year } = review
  const title = yearInReviewTitle(name, year)
  const image = publicYearInReviewImagePath(handle, year, 'og', kind)
  const png: Record<string, string> = {
    'og:image': `${origin.replace(/\/$/, '')}${image}`,
    'og:image:type': 'image/png',
  }
  return linkPreview({
    origin,
    path: publicYearInReviewPath(handle, year, kind),
    title,
    tab: `${title} · Finder`,
    description: yearText(year, kind, values),
    card: { path: image, shows: null },
  }).map((tag) =>
    'property' in tag && tag.property in png
      ? { property: tag.property, content: png[tag.property] ?? tag.content }
      : tag,
  )
}
