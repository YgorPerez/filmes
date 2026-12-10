import { buttonVariants } from './button-variants'
import { PRESSED_PILL } from './option'

/** A choice that is a button (a Programa, a time): the pill of a Clima's
 * option, marked the same way (#1166), with the room of its ✓ kept. The
 * option button has the `md` corner (#1213); this one keeps the pill, as
 * the Climas beside it. */
export const CHOICE_PILL = buttonVariants({
  variant: 'option',
  className: `rounded-pill gap-sm ${PRESSED_PILL} focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus`,
})
