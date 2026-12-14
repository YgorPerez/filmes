import type { ButtonHTMLAttributes, ReactNode } from 'react'
import { cx } from './cx'
import {
  buttonClass,
  type ButtonSize,
  type ButtonVariant,
} from './button-class'
import { Icon, type IconName } from './icons'

// The design system's buttons (#986). `primary` is the screen's one main
// action, the velvet seat's red (one per screen). `secondary` is every
// other action that matters: an outline on the raised surface. `quiet` is
// the small, frequent action (Limpar tudo, Pular): no box, the brand's ink;
// on its own row it takes `px-0`, so its words line up with the column (#1462).
// `danger` asks for care (Excluir): an outline in the error colour, never a
// red fill, so it never reads as the primary. Every size keeps the 44px tap
// target; `lg` is the full-width action at a sheet's foot.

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

// The public shell imports this directly to avoid loading the button icons.
export { AppLink } from '../app-link'
