import type { PlaybackProfileJson } from '@filmes/engine'
import type { ReactNode } from 'react'
import { personPath } from '#/content/paths'
import { SETTINGS_BACK } from './dates'
import { Alert } from './ds/notice'
import { Screen } from './ds/page-head'

/** The page of Reprodução and of Meu perfil: its title and its way back,
 * Ajustes for her and the page of the Pessoa she keeps otherwise, and what
 * it says when her preferences could not be read. */
export function SettingsScreen({
  title,
  profile,
  other,
  children,
}: {
  title: string
  profile: PlaybackProfileJson | null
  other: boolean
  children: (profile: PlaybackProfileJson, title: string) => ReactNode
}) {
  if (!profile)
    return (
      <Screen title={title} back={SETTINGS_BACK}>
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
      back={
        other ? { href: personPath(person, false), label: name } : SETTINGS_BACK
      }
    >
      {children(profile, full)}
    </Screen>
  )
}
