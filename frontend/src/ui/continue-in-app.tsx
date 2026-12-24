// Continuar no app (#2577, map #2567), from the failure screen, the player's
// options and the Voz panel: the server holds her place, and nothing opens the
// app by itself.

import type { ReactNode } from 'react'
import { languageElsewhereLabels } from '@filmes/finder/playback-recovery'
import { AppLink } from './ds/button'
import { buttonClass } from './ds/button-class'
import { ApkLink, useStableApk } from './finder-apk'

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

/** In Voz while another language plays for the one she wanted, which did not
 * play in this browser (#2578, #2567): the app may play it, at this place.
 * Nothing opens by itself. */
export function PreferredInApp({
  offer,
  primary,
}: {
  /** Before the VLC options: the app is the main action there (#2567). */
  primary?: boolean
  offer?: {
    language: string
    /** Real-Debrid's converter is what keeps it from playing (#3004). */
    converter?: boolean
    href: string
    continueInApp: (plain: string) => Promise<string>
  }
}) {
  if (!offer) return null
  const { note, action } = languageElsewhereLabels(
    offer.language,
    'app',
    offer.converter,
  )
  return (
    <section
      aria-label="Áudio no app"
      className="flex flex-wrap items-center gap-2"
    >
      <p className="w-full text-body-m text-fg-2">{note}</p>
      <OpenInFinder
        href={offer.href}
        label={action}
        continueInApp={offer.continueInApp}
        primary={primary}
      />
    </section>
  )
}
