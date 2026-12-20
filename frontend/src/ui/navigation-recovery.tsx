import { APP_PAGE } from '#/content/offline-path'
import { useRouter } from '@tanstack/react-router'
import { useRouteContext } from '@tanstack/react-router'
import { useEffect, useState } from 'react'
import { formButtonClass } from './ds/button-class'

type Status = 'slow' | { retry: string } | null
function observe(
  router: ReturnType<typeof useRouter>,
  setStatus: React.Dispatch<React.SetStateAction<Status>>,
) {
  let returning: string | undefined
  let warn: number | undefined
  let end: number | undefined
  function clear() {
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
      if (!hrefChanged) return
      warn = window.setTimeout(() => setStatus('slow'), 3000)
      end = window.setTimeout(() => {
        // A new history transaction supersedes the stalled loader, even if it ignores abort.
        returning = fromLocation?.href ?? '/'
        setStatus({ retry: toLocation.href })
        router.history.replace(returning)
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
  function clear() {
    window.clearTimeout(warning)
    show(null)
  }
  function start(event: NavigateEvent) {
    clear()
    if (
      event.destination.sameDocument ||
      event.formData ||
      event.downloadRequest !== null
    )
      return
    const url = new URL(event.destination.url)
    if (url.origin !== location.origin || !APP_PAGE.test(url.pathname)) return
    warning = window.setTimeout(() => show(url.href), 3000)
    event.signal.addEventListener('abort', clear, { once: true })
  }
  window.navigation?.addEventListener('navigate', start)
  window.addEventListener('pagehide', clear)
  return () => {
    window.clearTimeout(warning)
    window.navigation?.removeEventListener('navigate', start)
    window.removeEventListener('pagehide', clear)
  }
}

export default function NavigationRecovery() {
  const router = useRouter()
  const { owner } = useRouteContext({ from: '__root__' })
  const person = owner?.person ?? null
  useEffect(() => snapshots(router, person), [router, person])
  const [status, setStatus] = useState<Status>(null)
  const [destination, setDestination] = useState<string | null>(null)
  useEffect(() => observe(router, setStatus), [router])
  useEffect(() => documents(setDestination), [])
  function back() {
    if (status && status !== 'slow') return setStatus(null)
    if (!destination) return history.back()
    window.stop()
    setDestination(null)
  }

  if (!status && !destination) return null
  return (
    <div
      role="alert"
      className="fixed inset-x-0 top-0 z-50 flex flex-wrap items-center justify-center gap-sm bg-raised p-4 text-fg"
    >
      <p>
        {destination || status === 'slow'
          ? 'A página está demorando.'
          : 'O tempo de espera acabou.'}
      </p>
      <button
        type="button"
        className={formButtonClass()}
        onClick={() =>
          destination
            ? location.assign(destination)
            : status && status !== 'slow'
              ? location.assign(status.retry)
              : location.reload()
        }
      >
        Tentar de novo
      </button>
      <button
        type="button"
        className={formButtonClass({ variant: 'option' })}
        onClick={back}
      >
        Voltar
      </button>
    </div>
  )
}
