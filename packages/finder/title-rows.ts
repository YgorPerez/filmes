// The page of a title as rows of data (#3471, #3463), for a list to own its
// scroll: what each row says, and never what is drawn. What a row keeps while
// she looks at it is the page's (`kept-cards.ts`), since a list takes one
// row's views for another.
import { upcomingStart } from './play-labels.ts'
import type { Episode, Season } from './client'
import { type EpisodeRange, episodeRanges, rangeAt } from './episode-ranges.ts'
import type { EpisodeMark } from './episode-marks.ts'
import {
  earlierFrom,
  limitOf,
  openAt,
  type SeasonWindow,
} from './season-window.ts'
import { absoluteText } from './show-parts.ts'
import type { ShowProgressView, TvSection } from './title-page.ts'
import { seasonStart, TV_SECTIONS } from './title-page.ts'
import { plural } from './words.ts'

type Viewer = Pick<ShowProgressView, 'watched' | 'next'>

/** What the page keeps of the season that is open: which of its cards are on
 * it (`season-window.ts`), none until her place is known. */
export type KeptPart = {
  readonly season?: number
  readonly window?: SeasonWindow
}

/** What goes on from the last card: the Faixa after the ones in a row, or the
 * next Temporada. */
export type Onward =
  | { readonly range: EpisodeRange }
  | { readonly season: number }

export type EpisodeRow = {
  readonly kind: 'episode'
  /** The Episódio's id: what the page keeps of its card goes by it. */
  readonly key: string
  /** What the card shows, with the details that come after the season. */
  readonly item: Episode
  readonly upcomingHeading?: boolean
  /** As the season lists it: what plays, and what is downloaded. */
  readonly listed: Episode
  /** Right under the season's controls. */
  readonly first: boolean
  /** Escolher episódio goes to it. */
  readonly target: boolean
  readonly next: boolean
  readonly watched: boolean
  /** How much of it she saw, 0 to 100, and where she stopped, in ms. */
  readonly percent: number
  readonly position?: number
  /** What its button does with her Histórico, and on how many Episódios. */
  readonly mark?: EpisodeMark
  readonly count: number
  /** "Nº 50 na série", on an anime of more than one Temporada (#4228). */
  readonly absolute: string | null
}

export type SeasonRow =
  | { readonly kind: 'progress' | 'season'; readonly key: string }
  | {
      readonly kind: 'earlier'
      readonly key: string
      readonly count: number
      readonly open: boolean
    }
  | EpisodeRow
  | { readonly kind: 'onward'; readonly key: string; readonly to: Onward }
  /** What stands in the season's place, when there is none to show. */
  | {
      readonly kind: 'notice'
      readonly key: string
      /** The season with no Episódio yet. */
      readonly empty?: number
    }

export type TitleRow =
  | { readonly kind: 'head' | 'tabs'; readonly key: string }
  | {
      readonly kind: Exclude<TvSection, 'episodes'>
      readonly key: string
    }
  | SeasonRow

/** The tab a row is under; none for what is over the tabs, and for them. */
export function tabOf({ kind }: TitleRow): TvSection | undefined {
  switch (kind) {
    case 'head':
    case 'tabs':
      return undefined
    case 'why':
    case 'about':
    case 'cast':
    case 'similar':
      return kind
    default:
      return 'episodes'
  }
}

/** The whole page, every tab's rows in order: a page shows the ones of the
 * tab that is open (`tabOf`). One tab alone is not drawn. */
export function titleRows(
  tabs: readonly TvSection[],
  episodes: readonly SeasonRow[],
): readonly TitleRow[] {
  return [
    { kind: 'head', key: 'head' },
    ...(tabs.length > 1 ? [{ kind: 'tabs', key: 'tabs' } as const] : []),
    ...tabs.flatMap((tab): readonly TitleRow[] =>
      tab === 'episodes' ? episodes : [{ kind: tab, key: tab }],
    ),
  ]
}

/** The page's rows for a list with the tab `tab` open (#3472): the ones that
 * stay on the page whichever the list draws, since the season's button and the
 * downloads keep what she opened in them, and the ones it draws and recycles. */
export function listParts(
  rows: readonly TitleRow[],
  /** None: the TV's page is at its own list (#3964). */
  tab: TvSection | undefined,
) {
  const stays = ({ kind }: TitleRow) => kind === 'progress' || kind === 'season'
  return {
    held: rows.filter(stays),
    listed: tab ? rows.filter((row) => tabOf(row) === tab && !stays(row)) : [],
  }
}

/** A season for `season-window.ts`. What plays has a page of its own here. */
export function wholeOf(season: Season | undefined) {
  const episodes = season?.episodes ?? []
  return {
    length: episodes.length,
    ranges: episodeRanges(episodes),
    playing: -1,
  }
}

/** The TV's lines of Temporadas (#3967), by number. Until they come, and with
 * none, Episódios has one of its own. */
export const seasonLines = (
  seasons: readonly Season[] | null | undefined,
): readonly { key: number; name: string; detail?: string }[] =>
  seasons?.length
    ? seasons.map(({ number, episodes }) => ({
        key: number,
        name: 'Temporada ' + number,
        detail: plural(episodes.length, 'episódio', 'episódios'),
      }))
    : [{ key: 0, name: TV_SECTIONS.episodes }]

type Places = { start?: number; place?: number }

/** The card a season opens at: hers, in the range that has her `place`. */
function openingAt(
  { length, ranges }: ReturnType<typeof wholeOf>,
  { start, place }: Places,
) {
  const range = rangeAt(ranges, place ?? -1)
  const from = range?.start ?? 0
  const end = range?.end ?? length
  return (
    [start, place].find((at) => at !== undefined && at >= from && at < end) ??
    from
  )
}

/** What is on the page of a season (#3475): from the card it opened at, on
 * through three ranges at most, as on the site. It settles once her place is
 * known: after Vi até aqui, the card with its Desfazer stays. Another season
 * starts anew. `part` is the same object when nothing changed. */
export function settledPart(
  kept: KeptPart | undefined,
  season: Season | undefined,
  places: Places,
) {
  const whole = wholeOf(season)
  const was: KeptPart =
    kept && kept.season === season?.number ? kept : { season: season?.number }
  const opening = openAt(whole, openingAt(whole, places))
  const part =
    !was.window && places.start !== undefined
      ? { ...was, window: opening }
      : was
  const window = part.window ?? opening
  const { from, first } = window
  const end = limitOf(whole, first)
  return {
    part,
    whole,
    window,
    all: season?.episodes ?? [],
    episodes: season?.episodes.slice(first, end) ?? [],
    /** The ones over the first card, and whether they are all there. */
    earlier: {
      count: first - earlierFrom(whole, window),
      open: first === 0 && from > 0,
    },
    /** The range the list goes on to. */
    after: whole.ranges.find((range) => range.start === end),
  }
}

/** Where a season opens: the Episódio that Escolher episódio goes to, and the
 * first one in view, none until her place is known. A code she looked for is
 * in sight, wherever she is in the show. */
export function seasonPlace(
  episodes: readonly Episode[],
  {
    lookupCode,
    interrupted,
    viewer,
  }: {
    /** Of the Episódio she looked for. */
    lookupCode?: string
    interrupted?: string
    viewer?: Viewer
  },
) {
  const found = episodes.findIndex((item) => item.code === lookupCode)
  const hers =
    viewer && seasonStart(episodes, { interrupted, next: viewer.next })
  const start = hers === undefined || found < 0 ? hers : Math.min(hers, found)
  return {
    target:
      episodes[found] ??
      episodes.find((item) => item.episode === interrupted) ??
      episodes.find((item) => item.code === viewer?.next) ??
      episodes[0],
    start,
    /** What says which range is open. */
    place: found < 0 ? start : found,
  }
}

/** The rows of Episódios with what is open of a season. */
export function seasonRows(
  {
    all,
    episodes,
    earlier,
    after,
  }: Pick<
    ReturnType<typeof settledPart>,
    'all' | 'episodes' | 'earlier' | 'after'
  >,
  {
    progress,
    next,
    seasons = 1,
    details,
    viewer,
    watched,
    resume,
    target,
    counts,
    markOf,
    empty,
  }: {
    /** Whether a line over the season says how her history goes. */
    progress: boolean
    /** The number of the season after it. */
    next?: number
    /** How many seasons the show has. */
    seasons?: number
    /** Each Episódio's still and synopsis, once they come. */
    details?: ReadonlyMap<string, Episode>
    viewer?: Viewer
    watched?: ReadonlySet<string>
    /** The Episódio she stopped in. */
    resume?: { episode?: string; position?: number; percent: number }
    target?: Episode
    /** What Vi até aqui marks from each Episódio. */
    counts?: ReadonlyMap<string, number>
    markOf?: (episode: string) => EpisodeMark | undefined
    /** The season's number, when the Catálogo has none of its Episódios. */
    empty?: number
  },
): readonly SeasonRow[] {
  const heading = upcomingStart(all, details)
  const to = after ? { range: after } : next !== undefined && { season: next }
  return [
    ...(progress ? [{ kind: 'progress', key: 'progress' } as const] : []),
    { kind: 'season', key: 'season' },
    ...(empty === undefined
      ? []
      : [{ kind: 'notice', key: 'notice', empty } as const]),
    ...(earlier.count > 0 || earlier.open
      ? [{ kind: 'earlier', key: 'earlier', ...earlier } as const]
      : []),
    ...episodes.map((listed, at): EpisodeRow => {
      const { episode } = listed
      const stopped = resume?.episode === episode ? resume : undefined
      return {
        kind: 'episode',
        key: episode,
        ...(heading === episode && { upcomingHeading: true }),
        item: details?.get(episode) ?? listed,
        listed,
        first: at === 0,
        target: episode === target?.episode,
        next: viewer ? viewer.next === listed.code : !!stopped,
        watched: !!watched?.has(episode),
        percent: stopped?.percent ?? 0,
        position: stopped?.position,
        mark: markOf?.(episode),
        count: counts?.get(episode) ?? 0,
        absolute: absoluteText(listed.absolute, seasons),
      }
    }),
    ...(to ? [{ kind: 'onward', key: 'onward', to } as const] : []),
  ]
}
