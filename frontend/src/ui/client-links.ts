import { goesBack } from './came-from'
import { useRouter } from '@tanstack/react-router'
import { useEffect } from 'react'

// The app's links are plain `<a href>` (they work before the JavaScript and
// without it), so each one used to load a whole page from the server. Once
// the JavaScript is in, this hook sends a click on a link to one of the
// app's pages through the router instead, and starts reading that page's
// data on pointer intent (#995, #1736): when the finger or the mouse goes
// down on it, or when the mouse rests on it. The router keeps what it read
// for a while, so the page opens with it. A link the router has no page for
// (a download, `/auth/*`, a server route), one to another site or to a new
// tab, one to the same page with another query or `#part`, and one marked
// `data-reload` stay with the browser. A link to the same page that only
// switches what it shows (a tab of Meu gosto, a year of the Estatísticas, a
// name on the Link) says so with `data-route`, and the router opens it too
// (#1041).

/** How long the mouse rests on a link before its page is read: a pass
 * over it on the way somewhere else reads nothing. */
const HOVER_MS = 60

type AppRouter = ReturnType<typeof useRouter>

/** The address of `anchor` when the router opens it, or null when the
 * browser should. */
export function routerHref(
  anchor: HTMLAnchorElement,
  router: Pick<AppRouter, 'getMatchedRoutes' | 'options'>,
  here: Location,
): string | null {
  if (anchor.hasAttribute('download') || anchor.hasAttribute('data-reload'))
    return null
  const target = anchor.getAttribute('target')
  if (target !== null && target !== '' && target !== '_self') return null
  const raw = anchor.getAttribute('href')
  if (raw === null || raw.startsWith('#')) return null
  const url = new URL(raw, here.href)
  if (url.origin !== here.origin) return null
  // The same page with another query (a filter, a draw, a step of the
  // swipe) or another `#part`: its screen keeps state that a load of its
  // own resets, so the browser loads it as before, unless the link is a
  // tab of the page (`data-route`), whose query is all that changes.
  if (url.pathname === here.pathname && !anchor.hasAttribute('data-route'))
    return null
  const [, params, route] = router.getMatchedRoutes(url.pathname)
  // The router matches what it can of an address and keeps the rest in
  // `**`: `/trakt/conectar` is not the `/trakt` page, but the server's.
  if (params['**'] !== undefined) return null
  // A server route (an image, a download, a form's answer) has no page.
  if (!route?.options.component) return null
  const href = `${url.pathname}${url.search}${url.hash}`
  // The router writes some queries its own way (`p=a,b` as `p=a%2Cb`): an
  // address it would not keep as the link wrote it is the browser's.
  const { parseSearch, stringifySearch } = router.options
  return stringifySearch(parseSearch(url.search)) === url.search ? href : null
}

const anchorOf = (event: Event) =>
  event.target instanceof Element
    ? event.target.closest<HTMLAnchorElement>('a[href]')
    : null

/** A left click with no key held: the router may take it. */
const plainClick = (event: MouseEvent) =>
  !(
    event.defaultPrevented ||
    event.button !== 0 ||
    event.metaKey ||
    event.ctrlKey ||
    event.shiftKey ||
    event.altKey
  )

/** Sends the app's links through the router and reads their pages ahead on
 * pointer intent; once, in the root. */
export function useClientLinks() {
  const router = useRouter()
  useEffect(() => {
    const hrefOf = (anchor: HTMLAnchorElement | null) =>
      anchor ? routerHref(anchor, router, window.location) : null
    const preload = (href: string | null) => {
      // `href` decides where; the router's types still ask for a `to`.
      if (href !== null)
        void router.preloadRoute({ to: '/', href }).catch(() => {})
    }

    const onClick = (event: MouseEvent) => {
      if (!plainClick(event)) return
      const anchor = anchorOf(event)
      const href = hrefOf(anchor)
      if (href === null) return
      event.preventDefault()
      // A way back to the page right before this one goes back in the
      // history, so that page comes back as she left it (#1039).
      if (anchor?.hasAttribute('data-back') && goesBack(href))
        router.history.back()
      else void router.navigate({ href })
    }
    const onPointerDown = (event: PointerEvent) =>
      preload(hrefOf(anchorOf(event)))

    let resting: ReturnType<typeof setTimeout> | undefined
    const onPointerOver = (event: PointerEvent) => {
      if (event.pointerType !== 'mouse') return
      clearTimeout(resting)
      const anchor = anchorOf(event)
      if (anchor) resting = setTimeout(() => preload(hrefOf(anchor)), HOVER_MS)
    }
    const onPointerOut = () => clearTimeout(resting)

    document.addEventListener('click', onClick)
    document.addEventListener('pointerdown', onPointerDown)
    document.addEventListener('pointerover', onPointerOver)
    document.addEventListener('pointerout', onPointerOut)
    return () => {
      clearTimeout(resting)
      document.removeEventListener('click', onClick)
      document.removeEventListener('pointerdown', onPointerDown)
      document.removeEventListener('pointerover', onPointerOver)
      document.removeEventListener('pointerout', onPointerOut)
    }
  }, [router])
}
