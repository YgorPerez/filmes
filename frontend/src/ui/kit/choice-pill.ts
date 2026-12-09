import { buttonVariants } from './button-variants'
import { PRESSED_PILL } from './option'

/** A choice that is a button (a Programa, a time): the pill of a Clima's
 * option, marked the same way (#1166), with the room of its ✓ kept. */
export const CHOICE_PILL = buttonVariants({
  variant: 'option',
  className: `gap-sm ${PRESSED_PILL} focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus`,
})
