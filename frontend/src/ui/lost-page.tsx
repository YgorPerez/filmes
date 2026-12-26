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
import { PAGE_TITLE } from './ds/page-title'
import { PROFILE_REFUSALS } from '#/content/required'
import { RefusedRoute } from './profile-refusals'

// The frame of a page for an address that leads nowhere (`outside-shell.tsx`'s 404) and the error of a page that did
// not open (#3169), apart from the shells so that the open pages (`open-page.tsx`) draw the error in theirs (#2710).

/** A lost page's title, line and ways out. */
export function Page({
  title,
  lead,
  children,
}: {
  title: string
  lead?: string
  children?: ReactNode
}) {
  return (
    <main className="mx-auto flex w-full max-w-page flex-col gap-6 px-gutter pt-8">
      <div className="flex flex-col gap-1">
        <h1 className={PAGE_TITLE}>{title}</h1>
        {lead && (
          <p className="max-w-[60ch] text-pretty text-body-m text-fg-2">
            {lead}
          </p>
        )}
      </div>
      {children && (
        <div className="flex flex-wrap items-center gap-3">{children}</div>
      )}
    </main>
  )
}

const isOffline = () => !navigator.onLine
function onOffline(changed: () => void) {
  addEventListener('offline', changed)
  return () => removeEventListener('offline', changed)
}

/** A page that did not open: what the profile in use does not open says why
 * (#3677); any other, the way home alone; with no connection, it
 * waits and opens the page when that returns. */
export function LoadFailed({ error }: { error?: unknown }) {
  const reason = error instanceof Error ? error.message : ''
  return PROFILE_REFUSALS.includes(reason) ? (
    <RefusedRoute reason={reason} />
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
