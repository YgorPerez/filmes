// Continuar no app on return to the browser (#2577, map #2567). After
// Abrir no Finder, the browser keeps the continuation it asked for: back in
// Brave, after installing the app, pairing it or a restart, one tap opens
// the same place in the app while the server holds it, and a fresh hold
// once it expired. Nothing here opens the app by itself.

import { useEffect, useState, type ReactNode } from 'react'
import {
  finderLinks,
  forgetContinuation,
  heldContinuation,
  type PlaybackResume,
} from '@filmes/finder/handoff'
import { browserStorage } from '@filmes/finder/settings'
import { languageUnheardNote } from '@filmes/finder/playback-recovery'
import { languageName } from '@filmes/finder/web-player'
import { AppLink, Button } from './ds/button'
import { buttonClass } from './ds/button-class'
import { ApkLink, useStableApk } from './finder-apk'

const HELD = 'finder-continuation'

/** The page asked for a continuation: the panel reads it again. */
function continuationHeld() {
  window.dispatchEvent(new Event(HELD))
}

/** Instalar o Finder, only while the stable APK is there to download. */
function InstallFinder() {
  const { data: ready } = useStableApk()
  if (!ready) return null
  return <ApkLink>Instalar o Finder</ApkLink>
}

/** Abrir no Finder and Instalar o Finder, when the browser's options ran
 * out (#2577). With continueInApp, her place is held first (#2571); this page
 * stays if the app does not open. */
export function OpenInFinder({
  href,
  label,
  continueInApp,
  primary = false,
}: {
  href: string
  label: string
  continueInApp?: (plain: string) => Promise<string>
  /** The main way out, ahead of VLC. */
  primary?: boolean
}) {
  return (
    <>
      <FinderLink
        href={href}
        label={label}
        continueInApp={continueInApp}
        className={buttonClass({ variant: primary ? 'primary' : 'secondary' })}
      />
      <InstallFinder />
    </>
  )
}

/** The link alone. */
export function FinderLink({
  href,
  label,
  continueInApp,
  className,
}: {
  href: string
  label: ReactNode
  continueInApp?: (plain: string) => Promise<string>
  className: string
}) {
  return (
    <AppLink
      href={href}
      rel="noreferrer"
      className={className}
      onClick={
        continueInApp
          ? (event) => {
              event.preventDefault()
              void continueInApp(href).then((next) => {
                continuationHeld()
                location.assign(next)
              })
            }
          : undefined
      }
    >
      {label}
    </AppLink>
  )
}

/** Another language plays because the files in the profile's, or in the
 * language she chose, did not play in this browser (#2578, #2567): the app
 * may play them, at this place, in that language. Nothing opens by itself. */
export function PreferredInApp({
  offer,
  primary,
}: {
  /** In the VLC options: the app is the main action there (#2567). */
  primary?: boolean
  offer?: {
    language: string
    /** Real-Debrid's converter is what keeps it from playing (#3004). */
    converter?: boolean
    href: string
    label: string
    continueInApp: (plain: string) => Promise<string>
  }
}) {
  if (!offer) return null
  return (
    <section
      aria-label="Áudio no app"
      className="flex flex-wrap items-center gap-2"
    >
      <p className="w-full text-body-m text-fg-2">
        {offer.converter
          ? `${languageUnheardNote(languageName(offer.language), true)} No app do Finder, o áudio pode tocar.`
          : `Os arquivos com áudio em ${languageName(offer.language)} não tocaram neste navegador. No app do Finder eles podem tocar.`}
      </p>
      <OpenInFinder
        href={offer.href}
        label={offer.label}
        continueInApp={offer.continueInApp}
        primary={primary}
      />
    </section>
  )
}

type Title = { film: string; season?: number; episode?: number }

const titleTarget = ({ film, season, episode }: Title) =>
  season && episode ? { film, season, episode } : { film }

function useHeld({ film, season, episode }: Title) {
  const [held, setHeld] = useState<ReturnType<typeof heldContinuation>>(null)
  useEffect(() => {
    const target = titleTarget({ film, season, episode })
    const app = finderLinks(target).length > 0
    const read = () => {
      if (app && document.visibilityState === 'visible')
        setHeld(heldContinuation(browserStorage(), target))
    }
    read()
    window.addEventListener('pageshow', read)
    window.addEventListener('hashchange', read)
    window.addEventListener('focus', read)
    window.addEventListener(HELD, read)
    document.addEventListener('visibilitychange', read)
    return () => {
      window.removeEventListener('pageshow', read)
      window.removeEventListener('hashchange', read)
      window.removeEventListener('focus', read)
      window.removeEventListener(HELD, read)
      document.removeEventListener('visibilitychange', read)
    }
  }, [film, season, episode])
  return [held, setHeld] as const
}

export function HeldContinuation({
  target,
  continueAgain,
}: {
  target: Title
  continueAgain: (place: PlaybackResume) => Promise<string> | undefined
}) {
  const [held, setHeld] = useHeld(target)
  const [busy, setBusy] = useState(false)
  if (!held) return null
  const again = () => {
    setBusy(true)
    void Promise.resolve(continueAgain(held.place))
      .then((link) => {
        if (!link) return
        continuationHeld()
        location.assign(link)
      })
      .finally(() => setBusy(false))
  }
  return (
    <section
      aria-label="Continuar no app"
      className="flex flex-col gap-2 rounded-md border border-line bg-raised p-4"
    >
      <p className="text-body-m">
        {held.link
          ? 'O Finder continua de onde você parou.'
          : 'O lugar guardado para o app expirou. Continuar no app guarda de novo.'}{' '}
        Se o app não abriu, instale o Finder e toque em Continuar no app.
      </p>
      <div className="flex flex-wrap gap-2">
        {held.link ? (
          <AppLink
            href={held.link}
            rel="noreferrer"
            className={buttonClass({ variant: 'secondary' })}
          >
            Continuar no app
          </AppLink>
        ) : (
          <Button variant="secondary" disabled={busy} onClick={again}>
            Continuar no app
          </Button>
        )}
        <InstallFinder />
        <Button
          variant="quiet"
          onClick={() => {
            forgetContinuation(browserStorage(), titleTarget(target))
            setHeld(null)
          }}
        >
          Agora não
        </Button>
      </div>
    </section>
  )
}
