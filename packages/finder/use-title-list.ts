// Which list draws a title's page: FlashList on the phone (#3472), ours on the
// TV (#3473).
import { FlashTitleList } from './title-list-flash'
import { OwnTitleList } from './title-list-own'

/** The TV's never gives a card's views to another, as FlashList does, which
 * took the remote's focus off its card (#3473). */
export const titleList = (television: boolean) =>
  television ? OwnTitleList : FlashTitleList
