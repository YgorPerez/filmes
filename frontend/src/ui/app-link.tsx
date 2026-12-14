import { Link, useRouter } from '@tanstack/react-router'
import type { ComponentProps, MouseEvent } from 'react'
import { goesBack } from './came-from'

type Props = ComponentProps<'a'> & {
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
export function AppLink(props: Props) {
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
