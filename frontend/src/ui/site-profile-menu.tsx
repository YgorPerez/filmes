import { personColors } from '@filmes/engine/person-colors'
import { changeSiteProfile } from '#/content/profile-change'
import { loadFaces } from '#/content/profile-faces'
import { ProfileMenu } from './ds/profile-menu'
import { leaving } from './profile-follow'

// Her face at the end of the bar, signed in with a Conta (#3678): the profiles of all her Casas, one tap away.

const change = leaving(changeSiteProfile())

export function SiteProfileMenu({
  owner: { person, name, avatar },
}: {
  owner: { person: string; name: string; avatar?: string | undefined }
}) {
  const face = {
    person,
    name,
    avatar: {
      initial: name.slice(0, 1).toUpperCase(),
      color: personColors([person]).get(person) ?? 1,
      ...(avatar && { id: avatar }),
    },
  }
  return (
    <ProfileMenu
      viewers={[face]}
      households={[]}
      load={loadFaces}
      change={change}
      createHref="/casas/nova"
      forgotHref="/auth/pin"
    />
  )
}
