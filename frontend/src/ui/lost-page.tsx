import { Link, useLocation, useRouter } from '@tanstack/react-router'
import {
  useEffect,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react'
import { NOT_OPENED, PAGE_LIMIT_MS } from '@filmes/finder/page-read'
import { OFFLINE } from '#/content/offline-path'
import { buttonClass } from './ds/button-class'
import { Page } from './lost-page-frame'
import { RefusedRoute } from './profile-refusals'
import { refusedByProfile } from '#/content/required'

// The error of a page that did not open (#3169), apart from the shells so that the open pages (`open-page.tsx`) draw the error in theirs (#2710).

const isOffline = () => !navigator.onLine
function onOffline(changed: () => void) {
  addEventListener('offline', changed)
  return () => removeEventListener('offline', changed)
}

/** A page that did not open: what the profile in use does not open says why
 * (#3677); any other, the way home alone; with no connection, it
 * waits and opens the page when that returns. */
export function LoadFailed({ error }: { error?: unknown }) {
  return refusedByProfile(error) ? (
    <RefusedRoute reason={(error as Error).message} />
  ) : (
    <NotOpened />
  )
}

function NotOpened() {
  const router = useRouter()
  const { pathname } = useLocation()
  const gone = useSyncExternalStore(onOffline, isOffline, () => false)
  // Kept until the page opens: the error never shows in between.
  const [offline, setOffline] = useState(gone)
  if (gone && !offline) setOffline(true)
  useEffect(() => {
    if (!offline) return
    const again = () => void router.invalidate()
    if (navigator.onLine) again()
    addEventListener('online', again)
    return () => removeEventListener('online', again)
  }, [offline, router])
  if (offline)
    return (
      <div role="alert">
        <Page {...OFFLINE} />
      </div>
    )
  return (
    <div role="alert">
      <Page title={NOT_OPENED.title}>
        {/* The Início that did not open is asked for again from nothing. */}
        <Link
          to="/"
          reloadDocument={pathname === '/'}
          className={buttonClass({ variant: 'secondary' })}
        >
          {NOT_OPENED.home}
        </Link>
      </Page>
    </div>
  )
}

/** A page's skeleton until it opens, whatever it still waits for: at the
 * limit, the page that did not open. */
export function UntilOpen({ children }: { children: ReactNode }) {
  const [over, setOver] = useState(false)
  useEffect(() => {
    const timer = setTimeout(() => setOver(true), PAGE_LIMIT_MS)
    return () => clearTimeout(timer)
  }, [])
  return over ? <LoadFailed /> : children
}
