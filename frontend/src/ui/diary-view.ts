import type { SeenCounts } from '@filmes/finder/seen-words'
import type { HistorySeries } from '@filmes/finder/social-views'
import type { HistoryCard, HistoryScreenPage } from '#/platform/lists'

/** The pages read so far, as one. */
export type DiaryView = {
  series?: readonly HistorySeries[]
  items: readonly HistoryCard[]
  counts: SeenCounts
  /** The kinds worth offering over it (#3189). */
  kinds: HistoryScreenPage['kinds']
  /** Whether a page comes after the last one read. */
  more: boolean
}

/** The pages of a Diário read so far, as one; null with none. */
export function diaryOf(
  pages: ReadonlyArray<HistoryScreenPage | null> = [],
): DiaryView | null {
  const read = pages.filter((page) => page !== null)
  const [first] = read
  return first === undefined
    ? null
    : {
        items: read.flatMap((page) => page.items),
        series: first.series,
        counts: first.counts,
        kinds: first.kinds,
        more: read.at(-1)?.next != null,
      }
}
