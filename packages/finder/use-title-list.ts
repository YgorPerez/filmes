// Which list draws a title's page (`TITLE_LIST`, #3472).
import { createContext, use, type ComponentType } from 'react'
import { TITLE_LIST, type TitleListProps } from './title-list'
import { FlashTitleList } from './title-list-flash'
import { LegendTitleList } from './title-list-legend'

/** Behind functions, so the app loads only the library it uses. */
const LISTS: Record<
  typeof TITLE_LIST,
  () => ComponentType<TitleListProps> | null
> = {
  legend: () => LegendTitleList,
  flash: () => FlashTitleList,
  page: () => null,
}

/** The stories give each library in turn. */
export const TitleListContext = createContext(LISTS[TITLE_LIST]())

/** The list of a title's page, or none for one that draws every row: the TV
 * keeps it until its own ticket (#3473), which proves the remote's focus. */
export function useTitleList(television: boolean) {
  const list = use(TitleListContext)
  return television ? null : list
}
