import { buttonClass } from './ds/button-class'
import { CHOSEN_PRESSED } from './ds/chosen'
import { cx } from './ds/cx'

// The Hoje screens' buttons in the Sala de cinema (#991, DESIGN.md
// Buttons), under the names the screens already used: `primary` and `big`
// are the screen's one velvet button (`big` the whole width, 52px);
// `option` is every other action, secondary, and reads as chosen when
// pressed (`aria-pressed`: the one chosen look of `ds/chosen.ts`, the
// velvet outline on the light velvet, in bold, #1215, #1350; never only the colour, since the screen reader
// hears "pressionado"); `commit` is the
// decisive step of a form when the velvet is taken, the secondary in bold;
// `link` is the quiet one, with no inline padding, so its words line up
// with the column's edge on their own row (#1462). A `className` passed in replaces the classes it
// conflicts with.

type Variant = 'primary' | 'big' | 'option' | 'commit' | 'link'

const PRESSED = `aria-pressed:border-2 ${CHOSEN_PRESSED}`

export function buttonVariants({
  variant = 'primary',
  className,
}: { variant?: Variant; className?: string } = {}) {
  const base =
    variant === 'big'
      ? buttonClass({ size: 'lg' })
      : variant === 'primary'
        ? buttonClass()
        : variant === 'link'
          ? buttonClass({ variant: 'quiet', className: 'justify-start px-0' })
          : buttonClass({
              variant: 'secondary',
              className: cx(
                'bg-raised text-fg',
                variant === 'commit' ? 'font-bold' : PRESSED,
              ),
            })
  return cx(base, 'disabled:cursor-default disabled:opacity-60', className)
}
