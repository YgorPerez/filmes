import type { ButtonHTMLAttributes, ReactNode } from 'react'
import { cx } from './cx'
import { Icon, type IconName } from './icons'

// The design system's buttons (#986). `primary` is the screen's one main
// action, the velvet seat's red (one per screen). `secondary` is every
// other action that matters: an outline on the raised surface. `quiet` is
// the small, frequent action (Limpar tudo, Pular): no box, the brand's ink.
// `danger` asks for care (Excluir): an outline in the error colour, never a
// red fill, so it never reads as the primary. Every size keeps the 44px tap
// target; `lg` is the full-width action at a sheet's foot.

export type ButtonVariant = 'primary' | 'secondary' | 'quiet' | 'danger'
export type ButtonSize = 'md' | 'lg'

const BASE =
  'inline-flex cursor-pointer select-none items-center justify-center gap-2 font-ui no-underline transition-[background-color,border-color,color,transform] duration-(--duration-state) ease-(--ease-house) active:scale-[0.98] disabled:cursor-default disabled:opacity-50 disabled:active:scale-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink'

const VARIANTS: Record<ButtonVariant, string> = {
  primary: 'rounded-md bg-brand text-on-brand hover:brightness-110',
  secondary:
    'rounded-md border-(length:--border-width-stroke) border-line-strong bg-raised text-fg hover:border-fg',
  quiet: 'rounded-sm px-2 text-brand-ink underline-offset-4 hover:underline',
  danger:
    'rounded-md border-(length:--border-width-stroke) border-error bg-raised text-error',
}

const SIZES: Record<ButtonSize, string> = {
  md: 'min-h-11 px-4 text-control-m',
  lg: 'min-h-13 w-full px-5 text-control-m',
}

/** The classes of a button, for a link that looks like one. */
export function buttonClass({
  variant = 'primary',
  size = 'md',
  className,
}: { variant?: ButtonVariant; size?: ButtonSize; className?: string } = {}) {
  return cx(
    BASE,
    SIZES[size],
    VARIANTS[variant],
    variant === 'quiet' && 'min-h-11 px-2',
    className,
  )
}

export function Button({
  variant,
  size,
  icon,
  className,
  children,
  type = 'button',
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: ButtonVariant
  size?: ButtonSize
  /** A drawn icon before the words. */
  icon?: IconName
  children: ReactNode
}) {
  return (
    <button
      type={type}
      className={buttonClass({ variant, size, className })}
      {...rest}
    >
      {icon && <Icon name={icon} size={20} />}
      {children}
    </button>
  )
}

/** A button that is only an icon: it needs a name for the screen reader. */
export function IconButton({
  icon,
  label,
  className,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  icon: IconName
  label: string
}) {
  return (
    <button
      type="button"
      aria-label={label}
      className={cx(
        'inline-flex size-11 cursor-pointer items-center justify-center rounded-full text-fg transition-colors duration-(--duration-state) hover:bg-sunken focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-brand-ink',
        className,
      )}
      {...rest}
    >
      <Icon name={icon} size={22} />
    </button>
  )
}
