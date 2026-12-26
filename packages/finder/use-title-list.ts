// Which title's pages are a list (#3472).
import { FlashTitleList } from './title-list-flash'

/** The list of a title's page, or none for one that draws every row: the TV
 * keeps it until its own ticket (#3473), which proves the remote's focus. */
export const titleList = (television: boolean) =>
  television ? null : FlashTitleList
