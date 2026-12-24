import { Suspense, useEffect, useRef, useState } from 'react'
import { AppleSteps, InstallSheet } from './apple-install'
import { Button } from './ds/button'
import { buttonClass } from './ds/button-class'
import { Logo } from './ds/logo'
import { ApkLink, OpenInstalled, useStableApk } from './finder-apk'
import {
  answerAppInvite,
  insideAnotherApp,
  type InvitePath,
} from './page-pending'

// The app invite (#2946, map #2937 D9): a sheet that opens by itself the first time a phone opens Finder, on any page,
// and never again on that phone. The root loads this module only on a phone not invited yet (`useAppInvite`). The way
// back is Sobre o Finder (`install-sheet.tsx`).

const COPY = {
  title: 'Instale o Finder',
  lead: 'Ele abre com um toque na tela de início, sem a barra do navegador.',
  install: 'Instalar o app',
  browser: 'Abrir no navegador',
  apkHint: 'Depois de baixar, toque no arquivo para instalar.',
  later: 'Agora não',
} as const

/** What the invite never opens over: another sheet, question or menu, a
 * player, a field she is typing in, and the intro. */
const BUSY =
  'dialog[open], [role=dialog], [role=menu], [role=listbox], [data-player], [data-casting], video, audio, input:focus, textarea:focus, html[data-intro]'

/** The login up to who she is, and the vote with the link that leads to it. */
const WAITS = /^\/(?:entrar|aceite|reivindicar|participar)(?:\/|$)/u

function busy() {
  const { pathname, search } = window.location
  return (
    WAITS.test(pathname) ||
    // The Casa's way in, until someone is picked.
    (pathname === '/perfis' && !new URLSearchParams(search).get('pessoa')) ||
    document.querySelector(BUSY) !== null
  )
}

const LOOK_MS = 500

/** The same module as `InstallSheet`'s. */
const loadSheet = () => import('./ds/sheet-dialog')

/** True from the first moment nothing is in the way, once `ready`. */
function useFreeMoment(ready: boolean) {
  const [free, setFree] = useState(false)
  useEffect(() => {
    if (!ready || free) return
    // Loaded first, so the sheet is there the moment it opens and nothing
    // else can open in between. Without network, no invite on this visit.
    let loaded = false
    loadSheet().then(
      () => {
        loaded = true
      },
      () => {},
    )
    const timer = window.setInterval(() => {
      if (loaded && !busy()) setFree(true)
    }, LOOK_MS)
    return () => window.clearInterval(timer)
  }, [ready, free])
  return free
}

const takeFocus = (node: HTMLElement | null) => node?.focus()

/** How this phone installs it: the APK, or the way to the steps. */
function Install({ path, onSteps }: { path: InvitePath; onSteps: () => void }) {
  const [downloaded, setDownloaded] = useState(false)
  if (path === 'android')
    return (
      <>
        <ApkLink
          className={buttonClass({ variant: 'primary', size: 'lg' })}
          onClick={() => setDownloaded(true)}
        >
          {COPY.install}
        </ApkLink>
        <p className="text-center text-caption text-fg-2">{COPY.apkHint}</p>
        {downloaded && <OpenInstalled />}
      </>
    )
  return (
    <Button type="button" size="lg" onClick={onSteps}>
      {path === 'ios' ? COPY.install : COPY.browser}
    </Button>
  )
}

/** The sheet as it shows; `AppInvite` runs it. */
export function AppInviteSheet({
  path,
  open,
  onClose,
  onLater,
}: {
  path: InvitePath
  open: boolean
  onClose: () => void
  onLater: () => void
}) {
  // The page to install from, once she asks how.
  const [href, setHref] = useState('')
  // It opens by itself: the words take the focus, not the X.
  const words = useRef<HTMLDivElement>(null)
  const steps = path !== 'android' && href !== ''
  return (
    <InstallSheet
      open={open}
      onClose={onClose}
      title={COPY.title}
      initialFocus={words}
    >
      <div className="flex flex-col gap-section">
        {steps ? (
          <div ref={takeFocus} tabIndex={-1} className="outline-none">
            <AppleSteps path={path} href={href} />
          </div>
        ) : (
          <div
            ref={words}
            tabIndex={-1}
            className="flex items-center gap-4 outline-none"
          >
            <Logo variant="mark" height={56} />
            <p className="min-w-0 flex-1 text-body-l text-pretty">
              {COPY.lead}
            </p>
          </div>
        )}
        {/* The steps end the invite, except inside another app: there she
            comes back by the same link until she says no. */}
        {(!steps || path === 'in-app-ios') && (
          <div className="flex flex-col gap-2">
            {!steps && (
              <Install
                path={path}
                onSteps={() => setHref(window.location.href)}
              />
            )}
            <Button type="button" variant="quiet" size="lg" onClick={onLater}>
              {COPY.later}
            </Button>
          </div>
        )}
      </div>
    </InstallSheet>
  )
}

function InviteOnce({ path, ready }: { path: InvitePath; ready: boolean }) {
  const free = useFreeMoment(ready)
  const [closed, setClosed] = useState(false)
  useEffect(() => {
    // Inside another app nothing installs well and she comes back through
    // that link, so there only "Agora não" is an answer.
    if (free && !insideAnotherApp()) answerAppInvite()
  }, [free])
  const close = () => setClosed(true)
  if (!free) return null
  return (
    <Suspense fallback={null}>
      <AppInviteSheet
        path={path}
        open={!closed}
        onClose={close}
        onLater={() => {
          answerAppInvite()
          close()
        }}
      />
    </Suspense>
  )
}

/** Only while there is a stable APK to download. */
function AndroidInvite() {
  const { data: ready = false } = useStableApk()
  return <InviteOnce path="android" ready={ready} />
}

export default function AppInvite({ path }: { path: InvitePath }) {
  return path === 'android' ? (
    <AndroidInvite />
  ) : (
    <InviteOnce path={path} ready />
  )
}
