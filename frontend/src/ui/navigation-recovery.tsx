import { createPortal } from 'react-dom'
import { APP_PAGE } from '#/content/offline-path'
import { useRouter } from '@tanstack/react-router'
import { useRouteContext } from '@tanstack/react-router'
import { useEffect, useState } from 'react'
import { PAGE_LIMIT_MS } from '@filmes/finder/page-read'
import { behindVideo } from './page-reads'

// A page that opens behind a video never stops it (#3169, spec #3166 D18): the video plays on until the page is here,
// and one that does not open is dropped, with one line to say so.

const playingSheet = () =>
  document.querySelector('dialog[open]:has([data-playing], [data-player])')

function observe(router: ReturnType<typeof useRouter>, dropped: () => void) {
  /** Where a dropped page left her, while the router goes back to it. */
  let returning: string | undefined
  /** Settles when the router is on a page again: what the dropped page was
   * still reading ends then, and is asked anew when she opens it. */
  let settled = Promise.withResolvers<void>()
  let limit: number | undefined
  const pendingMs = router.options.defaultPendingMs
  function clear() {
    router.options.defaultPendingMs = pendingMs
    window.clearTimeout(limit)
    behindVideo()
  }
  const begin = router.subscribe(
    'onBeforeNavigate',
    ({ hrefChanged, fromLocation, toLocation }) => {
      clear()
      if (!playingSheet()) return
      // Revealing the destination skeleton would unmount the playing video.
      router.options.defaultPendingMs = Infinity
      if (!hrefChanged || returning === toLocation.href) return
      const drop = () => {
        window.clearTimeout(limit)
        // Its reads end at this same moment, and the router only leaves the
        // page once the browser has gone back: none may end the video.
        behindVideo(() => settled.promise)
        returning = fromLocation?.href ?? '/'
        dropped()
        // Undo the pending push so Back still closes the playing sheet.
        if (
          fromLocation &&
          toLocation.state.__TSR_index === fromLocation.state.__TSR_index + 1
        )
          router.history.back()
        else router.history.replace(returning, fromLocation?.state)
        return settled.promise
      }
      limit = window.setTimeout(() => void drop(), PAGE_LIMIT_MS)
      behindVideo(drop)
    },
  )
  const done = router.subscribe('onResolved', () => {
    clear()
    returning = undefined
    settled.resolve()
    settled = Promise.withResolvers()
  })
  return () => {
    clear()
    settled.resolve()
    begin()
    done()
  }
}

// Snapshot storage is useful only after a service worker can serve the
// offline reader, and so is the watch for the next version (#3171). A
// browser without one still gets navigation recovery.
function snapshots(
  router: ReturnType<typeof useRouter>,
  person: string | null,
  borrowed: boolean,
) {
  let active = true
  let stop: (() => void) | undefined
  void navigator.serviceWorker?.ready
    .then(() => import('./saved-pages'))
    .then(({ keepUp }) => {
      if (active) stop = keepUp(router, person, borrowed)
    })
    .catch(() => {})
  return () => {
    active = false
    stop?.()
  }
}

/** The same for a page the browser itself loads in place of this one. */
function documents(dropped: () => void) {
  let limit: number | undefined
  let leaving: string | undefined
  function clear() {
    window.clearTimeout(limit)
    leaving = undefined
  }
  // The service worker asks before it puts its skeleton in the place of this
  // page (`service-worker.js`): not while a video plays here.
  function answer({ data, ports }: MessageEvent) {
    const asked = data as { type?: unknown; url?: unknown } | null
    if (asked?.type === 'finder-leaving')
      ports[0]?.postMessage(asked.url === leaving)
  }
  function start(event: NavigateEvent) {
    clear()
    if (event.destination.sameDocument || !playingSheet()) return
    if (event.formData || event.downloadRequest !== null) return
    const url = new URL(event.destination.url)
    if (url.origin !== location.origin || !APP_PAGE.test(url.pathname)) return
    leaving = url.href.split('#')[0]
    event.signal.addEventListener('abort', clear, { once: true })
    limit = window.setTimeout(() => {
      window.stop()
      clear()
      dropped()
    }, PAGE_LIMIT_MS)
  }
  window.navigation?.addEventListener('navigate', start)
  window.addEventListener('pagehide', clear)
  navigator.serviceWorker?.addEventListener('message', answer)
  return () => {
    clear()
    window.navigation?.removeEventListener('navigate', start)
    window.removeEventListener('pagehide', clear)
    navigator.serviceWorker?.removeEventListener('message', answer)
  }
}

export default function NavigationRecovery() {
  const router = useRouter()
  const { owner } = useRouteContext({ from: '__root__' })
  const person = owner?.person ?? null
  const borrowed = owner?.borrowed ?? false
  useEffect(
    () => snapshots(router, person, borrowed),
    [router, person, borrowed],
  )
  const [dropped, setDropped] = useState(0)
  useEffect(() => {
    const say = () => setDropped((times) => times + 1)
    const stops = [observe(router, say), documents(say)]
    return () => stops.forEach((stop) => stop())
  }, [router])
  useEffect(() => {
    if (!dropped) return
    const timer = window.setTimeout(() => setDropped(0), 6000)
    return () => window.clearTimeout(timer)
  }, [dropped])

  if (!dropped) return null
  const line = (
    <p
      role="alert"
      className="pointer-events-none fixed inset-x-0 top-0 z-50 border-b border-line bg-raised p-4 text-center text-body-m text-fg"
    >
      A página não abriu.
    </p>
  )
  const sheet = playingSheet()
  return sheet ? createPortal(line, sheet) : line
}
