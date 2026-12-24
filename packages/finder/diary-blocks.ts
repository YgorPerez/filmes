// The Diário of the phone and the TV in blocks of a few lines (#2983): a page of the app scrolls as one, so a Diário of
// thousands draws the blocks near the screen and keeps the room of the others.
import { diaryMonths } from './diary.ts'
import type { KindFields } from './kind-choices.ts'
import { appendPage } from './personal.ts'
import type { HistoryView } from './social-views.ts'

export type DiaryBlock<T> = {
  readonly key: string
  /** The month, over its first block. */
  readonly title?: string
  readonly items: readonly T[]
}

/** `items` in blocks of `size`. */
export const blocksOf = <T>(
  items: readonly T[],
  size: number,
): readonly DiaryBlock<T>[] =>
  Array.from({ length: Math.ceil(items.length / size) }, (_, at) => ({
    key: String(at),
    items: items.slice(at * size, (at + 1) * size),
  }))

/** The months of `items`, each in blocks of `size` entries. */
export function diaryBlocks<T extends { readonly day: string | null }>(
  items: readonly T[],
  size: number,
): readonly DiaryBlock<T>[] {
  return diaryMonths(items).flatMap(({ key, title, items: of }) =>
    blocksOf(of, size).map((block, at) => ({
      ...block,
      key: `${key}/${at}`,
      ...(at === 0 && { title }),
    })),
  )
}

/** The first and the last of the blocks, one under the other, that stand between `from` and `to`. */
export function blocksInView(
  heights: readonly number[],
  from: number,
  to: number,
): [number, number] {
  const end = heights.length - 1
  let first = 0
  let bottom = heights[0] ?? 0
  while (first < end && bottom <= from) bottom += heights[++first]!
  let last = first
  while (last < end && bottom < to) bottom += heights[++last]!
  return [first, last]
}

/** The page of a Diário after `before`, only of `kinds` (#3189); the first of every kind without them. */
export type ReadDiary = (
  before?: string | null,
  kinds?: KindFields,
) => Promise<HistoryView>

/** Her Diário read again after a change, as far as she had it: `count` entries, of the kinds it is cut by. */
export async function readDiary(
  read: ReadDiary,
  count: number,
  cut?: KindFields,
): Promise<HistoryView> {
  const first = await read(null, cut)
  let shown = first
  while (shown.next && shown.items.length < count)
    shown = appendPage(shown, await read(shown.next, cut))
  return { ...shown, series: first.series, cut }
}
