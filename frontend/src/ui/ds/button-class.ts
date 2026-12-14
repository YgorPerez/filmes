import { cva } from 'class-variance-authority'
import { CHOSEN_PRESSED } from './chosen'
import { cx, withMergedClasses } from './cx'

// The classes of the design system's buttons (#986), apart from the
// components in `button.tsx`, so a link can look like a button.

export type ButtonVariant = 'primary' | 'secondary' | 'quiet' | 'danger'
export type ButtonSize = 'md' | 'lg'

const BASE =
  'inline-flex cursor-pointer select-none items-center justify-center gap-2 font-ui no-underline transition-[border-color,transform] duration-(--duration-state) ease-(--ease-house) active:scale-[0.98] disabled:cursor-default disabled:opacity-50 disabled:active:scale-100'
const FOCUS =
  'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink'

const VARIANTS: Record<ButtonVariant, string> = {
  // Disabled, the velvet goes: a faded velvet read as a light velvet, the
  // chosen look, so the action that cannot run yet is neutral (#1350).
  primary:
    'rounded-md bg-brand text-on-brand hover:brightness-110 disabled:bg-sunken disabled:text-fg-2 disabled:hover:brightness-100',
  secondary:
    'rounded-md border-(length:--border-width-stroke) border-line-strong bg-raised text-fg hover:border-fg',
  quiet: 'rounded-sm px-2 text-brand-ink underline-offset-4 hover:underline',
  danger:
    'rounded-md border-(length:--border-width-stroke) border-error bg-raised text-error hover:bg-sunken',
}

const SIZES: Record<ButtonSize, string> = {
  md: 'min-h-11 px-4 text-control-m',
  lg: 'min-h-13 w-full px-5 text-control-m',
}

/** A page's `lg` action from 900px (#1360): the phone's full width, capped
 * at the content's 320px on a wide page, never a 1000px velvet bar. */
export const PAGE_ACTION = 'min-[900px]:max-w-80'

/** The classes of a button, for a link that looks like one. */
export function buttonClass({
  variant = 'primary',
  size = 'md',
  className,
}: { variant?: ButtonVariant; size?: ButtonSize; className?: string } = {}) {
  return cx(
    BASE,
    FOCUS,
    SIZES[size],
    VARIANTS[variant],
    variant === 'quiet' && 'min-h-11 px-2',
    className,
  )
}

// Form controls and links share the button base. Their secondary action
// can also stay pressed, or commit a change in a nested form.
const variants = cva(cx(BASE, 'min-h-touch gap-sm text-control-m'), {
  variants: {
    variant: {
      primary: cx(VARIANTS.primary, 'px-xl'),
      big: cx(VARIANTS.primary, 'min-h-13 w-full px-3xl'),
      option: `rounded-md border-(length:--border-width-stroke) border-rule-strong bg-surface px-xl text-ink hover:border-ink aria-pressed:border-2 ${CHOSEN_PRESSED}`,
      // The step a form exists for when the screen's one velvet is taken
      // or too loud (#330: "Gravar" of an edit, "Tirar de vez"): the
      // secondary in bold. Never the pressed look, which says chosen:
      // under a marked group option, it read as one more choice (#347).
      commit:
        'rounded-md border-(length:--border-width-stroke) border-rule-strong bg-surface px-xl text-control-m font-bold text-ink hover:border-ink',
      link: 'justify-start px-0 text-control-s text-ink-2 underline underline-offset-3 active:scale-100',
    },
  },
  defaultVariants: { variant: 'primary' },
})

export const formButtonClass = withMergedClasses(variants)
