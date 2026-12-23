/** The look of a page's one title (#2828): the 34px display on the phone,
 * 48px from 900px. `PageHeader` and `Screen` draw it; a page whose title
 * takes the focus or names a section puts it on its own heading. */
export const PAGE_TITLE =
  'min-w-0 text-display text-balance font-stretch-condensed min-[900px]:text-display-wide'

/** The frame's column, the bar's and the page's: 720px, and the desktop's
 * from 900px. */
export const FRAME = 'max-w-page min-[900px]:max-w-wide'

// How a page lays its sections out from 900px, where one column would leave
// half of the desktop empty (#2962). Below it each one is the phone's column,
// in the same order.

/** What the page is about at the left, in a third, and its content beside it:
 * a menu, a form, a list of rows, a page of text. */
export const BESIDE =
  'flex flex-col gap-section min-[900px]:grid min-[900px]:grid-cols-[minmax(0,1fr)_minmax(0,2fr)] min-[900px]:items-start min-[900px]:gap-x-12'

/** The left of a `BESIDE` whose content scrolls past it: it stays in view
 * under the bar. */
export const STAYS = 'min-[900px]:sticky min-[900px]:top-22'

/** The content of a `BESIDE` whose left opens with the way back: it starts
 * level with the title. */
export const LEVEL = 'min-[900px]:pt-12'

/** Two halves, each a `COLUMN` of whole sections: they are read down one and
 * then the other, and a section that opens moves nothing in the other. */
export const COLUMNS =
  'flex flex-col gap-section min-[900px]:grid min-[900px]:grid-cols-2 min-[900px]:items-start min-[900px]:gap-x-6'
export const COLUMN = 'flex min-w-0 flex-col gap-section'

/** Cards that take as many columns as fit from 900px. The grid says its own
 * below. */
export const CARDS =
  'min-[900px]:grid-cols-[repeat(auto-fill,minmax(17rem,1fr))]'
/** Posters, the same. */
export const POSTERS =
  'min-[900px]:grid-cols-[repeat(auto-fill,minmax(9.5rem,1fr))]'
