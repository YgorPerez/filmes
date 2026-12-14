import { Link, useRouter } from '@tanstack/react-router'
import { goesBack } from '../came-from'

import type {
  ButtonHTMLAttributes,
  ComponentProps,
  MouseEvent,
  ReactNode,
} from 'react'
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

type LinkProps = ComponentProps<'a'> & {
  'data-route'?: boolean | string
  'data-back'?: boolean | string
  'data-reload'?: boolean | string
}

const plainClick = (event: MouseEvent<HTMLAnchorElement>) =>
  !event.defaultPrevented &&
  event.button === 0 &&
  ![event.metaKey, event.ctrlKey, event.altKey, event.shiftKey].some(Boolean)

/** Use the browser for downloads, external links, and pages that reset their
 * local state on a new query. Standalone pieces also render outside a router. */
export function AppLink(props: LinkProps) {
  const router = useRouter({ warn: false })
  const { href, onClick, ...rest } = props
  if (
    !router ||
    !href?.startsWith('/') ||
    href.startsWith('//') ||
    props.target ||
    props.download !== undefined ||
    props['data-reload'] !== undefined
  )
    return <a {...props} />
  const url = new URL(href, 'https://app.invalid')
  const [, params, route] = router.getMatchedRoutes(url.pathname)
  const search = router.options.parseSearch(url.search)
  if (
    !route?.options.component ||
    params['**'] !== undefined ||
    (url.pathname === router.state.location.pathname && !props['data-route']) ||
    router.options.stringifySearch(search) !== url.search
  )
    return <a {...props} />
  return (
    <Link
      {...rest}
      to={url.pathname}
      search={search}
      hash={url.hash.slice(1)}
      activeProps={{}}
      onClick={(event) => {
        onClick?.(event)
        if (
          props['data-back'] !== undefined &&
          plainClick(event) &&
          goesBack(href)
        ) {
          event.preventDefault()
          router.history.back()
        }
      }}
    />
  )
}
