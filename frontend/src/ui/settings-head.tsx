import type { PlaybackProfileJson } from '@filmes/engine'
import { useRouter } from '@tanstack/react-router'
import { useEffect, type ReactNode } from 'react'
import { personPath } from '#/content/paths'
import type { ScreenBack } from './ds/screen-back'
import { SETTINGS_BACK } from './dates'
import { Alert } from './ds/notice'
import { Screen } from './ds/page-head'
import { whenRests } from './when-rests'

/** Brings the code of Ajustes, and none of its data, once the page that goes
 * back to it rests: the first way out waited for it (#4814). */
function useSettingsAhead(leads: boolean) {
  const router = useRouter({ warn: false })
  useEffect(() => {
    const settings = leads && router?.routesByPath[SETTINGS_BACK.href]
    if (!settings) return
    // Code that did not come is asked for again by the way out.
    return whenRests(
      () => void router.loadRouteChunk(settings)?.catch(() => undefined),
    )
  }, [router, leads])
}

/** The page of Reprodução and of Editar perfil: its title and its way back,
 * `back` (Ajustes) for her and the page of the Pessoa she keeps otherwise, and what
 * it says when her preferences could not be read. */
export function SettingsScreen({
  title,
  profile,
  other,
  back = SETTINGS_BACK,
  children,
}: {
  title: string
  profile: PlaybackProfileJson | null
  other: boolean
  back?: ScreenBack
  children: (profile: PlaybackProfileJson, title: string) => ReactNode
}) {
  useSettingsAhead(!other && back === SETTINGS_BACK)
  if (!profile)
    return (
      <Screen title={title} back={back}>
        <Alert>
          Não deu para ler suas preferências agora. Tente de novo daqui a pouco.
        </Alert>
      </Screen>
    )
  const { name, person } = profile
  const full = other ? `${title} de ${name}` : title
  return (
    <Screen
      title={full}
      back={other ? { href: personPath(person, false), label: name } : back}
    >
      {children(profile, full)}
    </Screen>
  )
}
