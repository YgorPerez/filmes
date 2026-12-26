// The face of who signed in on a phone that is in no Casa (#3672), beside the
// brand on Sua Conta: its menu offers creating a Casa or connecting to one.
import { useEffect, useState } from 'react'
import { account, client, device } from './app-device'
import type { Screen } from './app-screens'
import { FaceButton, type ProfileMenuSource } from './profile-menu-view'
import { toast } from './toast'
import type { Pages } from './use-app'

type Account = Extract<Screen, { kind: 'you' }>

/** Connects this phone to a Casa, back to Sua Conta (#3199). */
export const connectCasa =
  (open: Pages['personal']['open'], back: Account['back']) => () =>
    void open(async () => ({
      ...(await client.challenge()),
      back: { kind: 'you', back },
    }))

/** Only a phone in no Casa has the login under Sua Conta (#3199). */
export const inNoCasa = (screen: Screen): screen is Account =>
  screen.kind === 'you' && screen.back?.kind === 'login'

export function OwnFace({
  open,
  screen,
}: Pick<Pages['around'], 'open'> & { screen: Account }) {
  const [own, setOwn] = useState<ProfileMenuSource['viewers'][number]>()
  useEffect(() => {
    let current = true
    account.profile().then(
      ({ profile, avatar }) => {
        const { handle, name } = profile
        const initial = name.slice(0, 1).toUpperCase()
        if (current)
          setOwn({
            person: handle,
            name,
            avatar: { initial, ...(avatar && { id: avatar }) },
          })
      },
      // The page under it reads the same and says why it did not open.
      () => undefined,
    )
    return () => {
      current = false
    }
  }, [])
  if (!own) return null
  return (
    <FaceButton
      viewers={[own]}
      origin={device.origin}
      television={device.television}
      menu={{
        profiles: () => [own],
        viewers: [own],
        casa: false,
        unlock: client.unlock,
        change: () => undefined,
        rows: {
          create: () =>
            void account
              .openSite('/casas')
              .catch(() => toast('Não foi possível abrir o site.')),
          connect: connectCasa(open, screen.back),
        },
      }}
    />
  )
}
