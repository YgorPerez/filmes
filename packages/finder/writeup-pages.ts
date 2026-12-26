// The Resenhas a title's page has in sight (#3832), on the site, the phone and the TV: the first few that came with the
// page, then the pages she asked for, which start over at the first and go on after its `next`.

import type {
  TitleWriteupsPage,
  TitleWriteupsView,
  TitleWriteupView,
} from './title-page.ts'

/** What she asked for beyond the first few. */
export type WriteupsRead = {
  /** How many there were on the page when she asked. */
  readonly since: number
  readonly items: readonly TitleWriteupView[]
  readonly next: string | null
}

/** What is in sight. The page read again says the newest of the ones it has;
 * with one more or one less, as when she writes hers, the list starts over. */
export function shownWriteups(first: TitleWriteupsView, read?: WriteupsRead) {
  if (read?.since !== first.total)
    return {
      items: first.items,
      opened: false,
      hasMore: first.total > first.items.length,
      cursor: undefined,
    }
  const fresh = new Map(first.items.map((item) => [item.target, item]))
  return {
    items: read.items.map((item) => fresh.get(item.target) ?? item),
    opened: true,
    hasMore: read.next !== null,
    cursor: read.next ?? undefined,
  }
}

/** The ones in sight and, after them, the ones `page` brought. */
export function withPage(
  first: TitleWriteupsView,
  shown: readonly TitleWriteupView[],
  page: Pick<TitleWriteupsPage, 'items' | 'next'>,
): WriteupsRead {
  const has = new Set(shown.map(({ target }) => target))
  return {
    since: first.total,
    items: [...shown, ...page.items.filter(({ target }) => !has.has(target))],
    next: page.next,
  }
}
