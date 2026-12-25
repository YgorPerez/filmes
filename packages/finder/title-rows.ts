// The page of a title as rows of data (#3471, #3463), for a list to own its
// scroll: what each row says, and never what is drawn. What a row keeps while
// she looks at it is the page's (`kept-cards.ts`), since a list takes one
// row's views for another.
import type { Episode, Season } from './client'
import { episodeRanges, rangeAt } from './episode-ranges.ts'
import type { EpisodeMark } from './episode-marks.ts'
import type { ShowProgressView, TitleTab } from './title-page.ts'
import { seasonStart } from './title-page.ts'

type Viewer = Pick<ShowProgressView, 'watched' | 'next'>

/** The way to the Episódios before the one she is on. */
export type Earlier = {
  readonly season?: number
  /** The Faixa de episódios open (#3475), by its first number. */
  readonly range?: number
  /** How many wait there; none until her place is known. */
  readonly from?: number
  readonly open: boolean
}

export type EpisodeRow = {
  readonly kind: 'episode'
  /** The Episódio's id: what the page keeps of its card goes by it. */
  readonly key: string
  /** What the card shows, with the details that come after the season. */
  readonly item: Episode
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
  /** What stands in the season's place, when there is none to show. */
  | { readonly kind: 'notice'; readonly key: string }

export type TitleRow =
  | { readonly kind: 'head' | 'tabs'; readonly key: string }
  | {
      readonly kind: Exclude<TitleTab, 'episodes'>
      readonly key: string
    }
  | SeasonRow

/** The tab a row is under; none for what is over the tabs, and for them. */
export function tabOf({ kind }: TitleRow): TitleTab | undefined {
  switch (kind) {
    case 'head':
    case 'tabs':
      return undefined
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
  tabs: readonly TitleTab[],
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
export function listParts(rows: readonly TitleRow[], tab: TitleTab) {
  const stays = ({ kind }: TitleRow) => kind === 'progress' || kind === 'season'
  return {
    held: rows.filter(stays),
    listed: rows.filter((row) => tabOf(row) === tab && !stays(row)),
  }
}

/** Another range of the season, from its start. */
export const inRange = ({ season }: Earlier, range: number): Earlier => ({
  season,
  range,
  open: false,
})

/** What is on the page of a season: all of it, or the range that she chose or
 * has her `place` (#3475), and where in it the first card in view is. Settled
 * once her place is known: after Vi até aqui, the card with its Desfazer stays.
 * Another season starts anew. `earlier` is the same object when nothing
 * changed. */
export function settledPart(
  kept: Earlier | undefined,
  season: Season | undefined,
  { start, place }: { start?: number; place?: number },
) {
  const all = season?.episodes ?? []
  const ranges = episodeRanges(all)
  const was: Earlier =
    kept && kept.season === season?.number
      ? kept
      : { season: season?.number, open: false }
  const range = rangeAt(ranges, place ?? -1, was.range)
  const episodes = range ? all.slice(range.start, range.end) : all
  const settles = was.from === undefined && start !== undefined
  const first = range?.start ?? 0
  const from =
    [start, place].find(
      (at) => at !== undefined && episodes[at - first] !== undefined,
    ) ?? first
  const earlier = settles
    ? { ...was, range: range?.first, from: from - first }
    : was
  return { earlier, ranges, range, episodes }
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
  }: { lookupCode?: string; interrupted?: string; viewer?: Viewer },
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

/** The rows of Episódios with the season `chosen` open, or a range of it. */
export function seasonRows(
  chosen: Pick<Season, 'episodes'>,
  {
    progress,
    earlier,
    details,
    viewer,
    watched,
    resume,
    target,
    counts,
    markOf,
  }: {
    /** Whether a line over the season says how her history goes. */
    progress: boolean
    earlier: Earlier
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
  },
): readonly SeasonRow[] {
  const count = earlier.from ?? 0
  const from = earlier.open ? 0 : count
  return [
    ...(progress ? [{ kind: 'progress', key: 'progress' } as const] : []),
    { kind: 'season', key: 'season' },
    ...(count > 0
      ? [
          {
            kind: 'earlier',
            key: 'earlier',
            count,
            open: earlier.open,
          } as const,
        ]
      : []),
    ...chosen.episodes.slice(from).map((listed, at): EpisodeRow => {
      const { episode } = listed
      const stopped = resume?.episode === episode ? resume : undefined
      return {
        kind: 'episode',
        key: episode,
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
      }
    }),
  ]
}
