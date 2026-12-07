import { buttonClass } from './ds/button-class'
import { cx } from './ds/cx'

// The Hoje screens' buttons in the Sala de cinema (#991, DESIGN.md
// Buttons), under the names the screens already used: `primary` and `big`
// are the screen's one velvet button (`big` the whole width, 52px);
// `option` is every other action, secondary, and reads as chosen when
// pressed (`aria-pressed`: brand-tint and a velvet outline, never only the
// colour, since the screen reader hears "pressionado"); `commit` is the
// decisive step of a form when the velvet is taken, the secondary in bold;
// `link` is the quiet one. A `className` passed in replaces the classes it
// conflicts with.

type Variant = 'primary' | 'big' | 'option' | 'commit' | 'link'

const PRESSED =
  'aria-pressed:border-2 aria-pressed:border-brand-ink aria-pressed:bg-brand-tint aria-pressed:font-bold'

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
          ? buttonClass({ variant: 'quiet', className: 'justify-start' })
          : buttonClass({
              variant: 'secondary',
              className: cx(
                'bg-raised text-fg',
                variant === 'commit' ? 'font-bold' : PRESSED,
              ),
            })
  return cx(base, 'disabled:cursor-default disabled:opacity-60', className)
}
