import { personColors } from '@filmes/engine/person-colors'
import { changeCasaProfile, changeSiteProfile } from '#/content/profile-change'
import { loadFaces } from '#/content/profile-faces'
import { ProfileMenu } from './ds/profile-menu'
import { leaving } from './profile-follow'

// Her face at the end of the bar, signed in with a Conta (#3678): the profiles of all her Casas, one tap away. On a
// Casa's browser (#3679), those of that Casa, and what its own page offers.

const SIGNED = {
  change: leaving(changeSiteProfile()),
  createHref: '/casas/nova',
  forgotHref: '/auth/pin',
}
const CASA = {
  change: leaving(changeCasaProfile, { later: true }),
  pickerHref: '/perfis',
  groupHref: '/perfis?grupo=sim',
}

export function SiteProfileMenu({
  owner: { person, name, avatar, casa },
}: {
  owner: {
    person: string
    name: string
    avatar?: string | undefined
    casa?: string | undefined
  }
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
      {...(casa ? CASA : SIGNED)}
    />
  )
}
