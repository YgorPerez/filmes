// Which list draws a title's page: the phone's (#3472), and the TV's
// (`TV_TITLE_LIST`, #3473).
import { createContext, use, type ComponentType } from 'react'
import { TV_TITLE_LIST, type TitleListProps } from './title-list'
import { FlashTitleList } from './title-list-flash'
import { OwnTitleList } from './title-list-own'

/** None draws every row. */
type List = ComponentType<TitleListProps> | null

const TV_LISTS: Record<typeof TV_TITLE_LIST, List> = {
  phone: FlashTitleList,
  own: OwnTitleList,
  page: null,
}

export const TITLE_LISTS: { phone: List; tv: List } = {
  phone: FlashTitleList,
  tv: TV_LISTS[TV_TITLE_LIST],
}

/** The stories give the TV each list in turn. */
export const TitleListContext = createContext(TITLE_LISTS)

/** The list of a title's page, or none for one that draws every row. */
export function useTitleList(television: boolean) {
  const lists = use(TitleListContext)
  return television ? lists.tv : lists.phone
}
