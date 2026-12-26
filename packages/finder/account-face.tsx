// The face of who signed in on a phone that is in no Casa (#3672), beside the
// brand on Sua Conta: its menu offers creating a Casa or connecting to one.
import { useEffect, useState } from 'react'
import { actionFailed } from './app-failure-report'
import { isOnline } from './connection'
import type { PersonalClient } from './personal'
import { FaceButton, type ProfileMenuSource } from './profile-menu-view'
import { toast } from './toast'

export type FaceAccount = Pick<
  PersonalClient,
  'signedIn' | 'profile' | 'openSite'
>

type Own = ProfileMenuSource['viewers']

/** Who signed in, as far as the phone knows: undefined while nobody has, and
 * empty until her profile comes, or when it does not (#3671). */
function useOwn(account: FaceAccount) {
  const [own, setOwn] = useState<Own>()
  useEffect(() => {
    let current = true
    const show = (next: Own) => {
      if (current) setOwn(next)
    }
    const read = async () => {
      // The phone's own answer: it waits for no server.
      if (!(await account.signedIn())) return
      show([])
      const { profile, avatar } = await account.profile()
      const { handle, name } = profile
      const initial = name.slice(0, 1).toUpperCase()
      const face = { initial, ...(avatar && { id: avatar }) }
      show([{ person: handle, name, avatar: face }])
    }
    void read().catch((error) => {
      // The page under it says that it did not open; her menu stays. With no
      // connection there is nothing wrong to report.
      if (isOnline()) actionFailed('own_face', error, [])
    })
    return () => {
      current = false
    }
  }, [account])
  return own
}

export function AccountFace({
  account,
  origin,
  connect,
}: {
  account: FaceAccount
  origin: string
  /** Connects this phone to a Casa. */
  connect: () => void
}) {
  const own = useOwn(account)
  if (!own) return null
  const create = () =>
    void account.openSite('/casas').catch((error) => {
      actionFailed('open_site', error, [])
      toast('Não foi possível abrir o site.')
    })
  return (
    <FaceButton
      viewers={own}
      origin={origin}
      television={false}
      menu={{
        profiles: () => own,
        viewers: own,
        casa: false,
        // Alone, she is the one in use: a tap on her face changes nothing.
        unlock: () => Promise.reject(new Error('No other profile')),
        change: () => undefined,
        rows: { create, connect },
      }}
    />
  )
}
