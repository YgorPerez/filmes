import { FormButton } from './shadcn/button'
import { createPortal } from 'react-dom'
import { APP_PAGE } from '#/content/offline-path'
import { useRouter } from '@tanstack/react-router'
import { useRouteContext } from '@tanstack/react-router'
import { useEffect, useState } from 'react'

const playingSheet = () =>
  document.querySelector('dialog[open]:has([data-playing], [data-player])')

type Status = { slow: boolean; retry: () => void; cancel: () => void } | null
function observe(
  router: ReturnType<typeof useRouter>,
  setStatus: React.Dispatch<React.SetStateAction<Status>>,
) {
  let returning: string | undefined
  let warn: number | undefined
  let end: number | undefined
  const pendingMs = router.options.defaultPendingMs
  function clear() {
    if (router.options.defaultPendingMs === Infinity)
      router.options.defaultPendingMs = pendingMs
    window.clearTimeout(warn)
    window.clearTimeout(end)
  }
  const begin = router.subscribe(
    'onBeforeNavigate',
    ({ hrefChanged, fromLocation, toLocation }) => {
      clear()
      if (returning === toLocation.href) return
      returning = undefined
      setStatus(null)
      const playing = playingSheet()
      // Revealing the destination skeleton would unmount the playing video.
      if (playing) router.options.defaultPendingMs = Infinity
      if (!hrefChanged && !playing) return
      const retry = () => {
        clear()
        setStatus(null)
        returning = undefined
        if (router.latestLocation.href === toLocation.href)
          void router.invalidate({
            forcePending: !playing,
            filter: (match) => match.pathname === toLocation.pathname,
          })
        else router.history.replace(toLocation.href, toLocation.state)
      }
      const cancel = () => {
        clear()
        setStatus(null)
        // Undo the pending push so Back still closes the playing sheet.
        if (
          fromLocation &&
          toLocation.state.__TSR_index === fromLocation.state.__TSR_index + 1
        )
          router.history.back()
        else
          router.history.replace(fromLocation?.href ?? '/', fromLocation?.state)
      }
      warn = window.setTimeout(
        () => setStatus({ slow: true, retry, cancel }),
        3000,
      )
      if (playing) return
      end = window.setTimeout(() => {
        returning = fromLocation?.href ?? '/'
        setStatus({ slow: false, retry, cancel: () => setStatus(null) })
        router.history.replace(returning, fromLocation?.state)
      }, 10000)
    },
  )
  const done = router.subscribe('onResolved', () => {
    clear()
    if (!returning) setStatus(null)
    returning = undefined
  })
  return () => {
    clear()
    begin()
    done()
  }
}

// Snapshot storage is useful only after a service worker can serve the
// offline reader. A browser without one still gets navigation recovery.
function snapshots(
  router: ReturnType<typeof useRouter>,
  person: string | null,
) {
  let active = true
  let stop: (() => void) | undefined
  void navigator.serviceWorker?.ready
    .then(() => import('./saved-pages'))
    .then(({ listen }) => {
      if (active) stop = listen(router, person)
    })
    .catch(() => {})
  return () => {
    active = false
    stop?.()
  }
}

function documents(show: (url: string | null) => void) {
  let warning: number | undefined
  let leaving: string | undefined
  function clear() {
    window.clearTimeout(warning)
    leaving = undefined
    show(null)
  }
  // The service worker asks before it replaces a slow page with its own
  // message (#2685): while this page is here, only this one speaks.
  function answer({ data, ports }: MessageEvent) {
    const asked = data as { type?: unknown; url?: unknown } | null
    if (asked?.type === 'finder-leaving')
      ports[0]?.postMessage(asked.url === leaving)
  }
  function start(event: NavigateEvent) {
    clear()
    if (event.destination.sameDocument) return
    leaving = event.destination.url.split('#')[0]
    event.signal.addEventListener('abort', clear, { once: true })
    if (event.formData || event.downloadRequest !== null) return
    const url = new URL(event.destination.url)
    if (url.origin !== location.origin || !APP_PAGE.test(url.pathname)) return
    warning = window.setTimeout(() => show(url.href), 3000)
  }
  window.navigation?.addEventListener('navigate', start)
  window.addEventListener('pagehide', clear)
  navigator.serviceWorker?.addEventListener('message', answer)
  return () => {
    window.clearTimeout(warning)
    window.navigation?.removeEventListener('navigate', start)
    window.removeEventListener('pagehide', clear)
    navigator.serviceWorker?.removeEventListener('message', answer)
  }
}

/** Takes a waiting version between two pages. Its code loads only once
 * there is another version than the active one. */
function nextVersion(router: ReturnType<typeof useRouter>) {
  const stop = new AbortController()
  const { signal } = stop
  void navigator.serviceWorker?.ready.then((reg) => {
    const load = () => {
      void import('./next-version')
        .then(({ takeNextVersion }) => takeNextVersion(router, reg, signal))
        .catch(() => {})
    }
    if (reg.installing || reg.waiting) load()
    else reg.addEventListener('updatefound', load, { once: true, signal })
  })
  return () => stop.abort()
}

export default function NavigationRecovery() {
  const router = useRouter()
  useEffect(() => nextVersion(router), [router])
  const { owner } = useRouteContext({ from: '__root__' })
  const person = owner?.person ?? null
  useEffect(() => snapshots(router, person), [router, person])
  const [status, setStatus] = useState<Status>(null)
  const [destination, setDestination] = useState<string | null>(null)
  useEffect(() => observe(router, setStatus), [router])
  useEffect(() => documents(setDestination), [])
  function back() {
    if (!destination) return status?.cancel()
    window.stop()
    setDestination(null)
  }

  if (!status && !destination) return null
  const sheet = playingSheet()
  const alert = (
    <div
      role="alert"
      className="fixed inset-x-0 top-0 z-50 flex flex-wrap items-center justify-center gap-2 bg-raised p-4 border-b border-line text-fg"
    >
      <p className="basis-full text-center text-body-m">
        {destination || status?.slow
          ? 'A página está demorando.'
          : 'O tempo de espera acabou.'}
      </p>
      <FormButton
        type="button"

        onClick={() => {
          if (!destination) return status?.retry()
          window.stop()
          setDestination(null)
          location.assign(destination)
        }}
      >
        Tentar de novo
      </FormButton>
      <FormButton type="button" variant="option" onClick={back}>
        {status?.slow || sheet ? 'Cancelar' : 'Voltar'}
      </FormButton>
    </div>
  )
  return sheet ? createPortal(alert, sheet) : alert
}
