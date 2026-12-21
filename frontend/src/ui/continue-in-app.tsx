// Continuar no app on return to the browser (#2577, map #2567). After
// Abrir no Finder, the browser keeps the continuation it asked for: back in
// Brave, after installing the app, pairing it or a restart, one tap opens
// the same place in the app while the server holds it, and a fresh hold
// once it expired. Nothing here opens the app by itself.

import { useEffect, useState } from 'react'
import {
  finderLinks,
  forgetContinuation,
  heldContinuation,
  type PlaybackResume,
} from '@filmes/finder/handoff'
import { browserStorage } from '@filmes/finder/settings'
import { AppLink, Button } from './ds/button'
import { buttonClass } from './ds/button-class'
import { STABLE_APK, useStableApk } from './finder-apk'

const HELD = 'finder-continuation'

/** The page asked for a continuation: the panel reads it again. */
export function continuationHeld() {
  window.dispatchEvent(new Event(HELD))
}

/** Instalar o Finder, only while the stable APK is there to download. */
export function InstallFinder() {
  const { data: ready } = useStableApk()
  if (!ready) return null
  return (
    <a
      href={STABLE_APK}
      download
      className={buttonClass({ variant: 'secondary' })}
    >
      Instalar o Finder
    </a>
  )
}

type Title = { film: string; season?: number; episode?: number }

const titleTarget = ({ film, season, episode }: Title) =>
  season && episode ? { film, season, episode } : { film }

function useHeld({ film, season, episode }: Title) {
  const [held, setHeld] = useState<ReturnType<typeof heldContinuation>>(null)
  useEffect(() => {
    const target = titleTarget({ film, season, episode })
    if (!finderLinks(target).length) return
    const read = () => {
      if (document.visibilityState === 'visible')
        setHeld(heldContinuation(browserStorage(), target))
    }
    read()
    const events = ['pageshow', 'hashchange', 'focus', HELD] as const
    for (const event of events) window.addEventListener(event, read)
    document.addEventListener('visibilitychange', read)
    return () => {
      for (const event of events) window.removeEventListener(event, read)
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
  const again = async () => {
    setBusy(true)
    const link = await continueAgain(held.place)
    setBusy(false)
    if (!link) return
    continuationHeld()
    location.assign(link)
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
            className={buttonClass({ variant: 'primary' })}
          >
            Continuar no app
          </AppLink>
        ) : (
          <Button disabled={busy} onClick={() => void again()}>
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
