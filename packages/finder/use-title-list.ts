// Which list draws a title's page (`TITLE_LIST`, #3472, and `TV_TITLE_LIST`,
// #3473).
import { createContext, use, type ComponentType } from 'react'
import { TITLE_LIST, TV_TITLE_LIST, type TitleListProps } from './title-list'
import { FlashTitleList } from './title-list-flash'
import { LegendTitleList } from './title-list-legend'
import { OwnTitleList } from './title-list-own'

/** None draws every row. */
type List = ComponentType<TitleListProps> | null

/** Behind functions, so the app loads only the library it uses. */
const LISTS: Record<typeof TITLE_LIST, () => List> = {
  legend: () => LegendTitleList,
  flash: () => FlashTitleList,
  page: () => null,
}

const phone = LISTS[TITLE_LIST]()

const TV_LISTS: Record<typeof TV_TITLE_LIST, () => List> = {
  phone: () => phone,
  own: () => OwnTitleList,
}

export const TITLE_LISTS = { phone, tv: TV_LISTS[TV_TITLE_LIST]() }

/** The stories give each list in turn. */
export const TitleListContext = createContext(TITLE_LISTS)

/** The list of a title's page, or none for one that draws every row. */
export function useTitleList(television: boolean) {
  const lists = use(TitleListContext)
  return television ? lists.tv : lists.phone
}
