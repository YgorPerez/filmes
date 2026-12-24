import { cx } from './cx'

/** One line of chips: it scrolls sideways on the phone, to the screen's
 * edges, and wraps from 900px. */
export const CHIP_LINE = cx(
  '-mx-gutter -my-1 flex gap-2 overflow-x-auto px-gutter py-1 [scrollbar-width:none] *:shrink-0',
  'min-[900px]:mx-0 min-[900px]:flex-wrap min-[900px]:overflow-visible min-[900px]:px-0',
)
