// The Diário of the phone and the TV in blocks of a few lines (#2983): a page of the app scrolls as one, so a Diário of
// thousands draws the blocks near the screen and keeps the room of the others.
import { blocksOf, type Block } from './blocks.ts'
import { diaryMonths } from './diary.ts'
import type { KindFields } from './kind-choices.ts'
import { appendPage } from './personal.ts'
import type { HistoryView } from './social-views.ts'

/** The months of `items`, each in blocks of `size` entries. */
export function diaryBlocks<T extends { readonly day: string | null }>(
  items: readonly T[],
  size: number,
): readonly Block<T>[] {
  return diaryMonths(items).flatMap(({ key, title, items: of }) =>
    blocksOf(of, size).map((block, at) => ({
      ...block,
      key: `${key}/${at}`,
      ...(at === 0 && { title }),
    })),
  )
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
