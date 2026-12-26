// Who signed in on a phone that is in no Casa (#3672), at the top of Sua
// Conta (#3686): her face alone, and creating a Casa or connecting to one.
import { actionFailed } from './app-failure-report'
import type { PersonalClient } from './personal'
import type { SocialPerson } from './social-views'
import { toast } from './toast'
import { YouFaces } from './you-faces'

export function AccountFaces({
  account,
  view,
  connect,
}: {
  account: Pick<PersonalClient, 'openSite' | 'origin'>
  /** None when it did not come: what she may do is there anyway (#3671). */
  view?: { profile: SocialPerson; avatar?: string }
  /** Connects this phone to a Casa. */
  connect: () => void
}) {
  const own = view
    ? [
        {
          person: view.profile.handle,
          name: view.profile.name,
          avatar: {
            initial: view.profile.name.slice(0, 1).toUpperCase(),
            ...(view.avatar && { id: view.avatar }),
          },
        },
      ]
    : []
  const create = () =>
    void account.openSite('/casas').catch((error) => {
      actionFailed('open_site', error, [])
      toast('Não foi possível abrir o site.')
    })
  return (
    <YouFaces
      origin={account.origin}
      profiles={() => own}
      viewers={own}
      casa={false}
      // Alone, she is the one in use: a tap on her face changes nothing.
      unlock={() => Promise.reject(new Error('No other profile'))}
      change={() => undefined}
      rows={{ create, connect }}
    />
  )
}
