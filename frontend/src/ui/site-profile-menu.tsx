import { personColors } from '@filmes/engine/person-colors'
import { ProfileMenu } from './ds/profile-menu'
import type { MenuFace } from './ds/profile-menu-props'
import { leaving } from './profile-follow'

// Her face at the end of the bar, signed in with a Conta (#3678): the profiles of all her Casas, one tap away. On a
// Casa's browser (#3679), those of that Casa, and what its own page offers; a group is there with all its faces (#3671).

// Every page draws this: what the menu asks the server comes with its faces, and is there by the time she taps one.
const changes = () => import('#/content/profile-change')
const load = async () => {
  const [{ loadFaces }] = await Promise.all([
    import('#/content/profile-faces'),
    changes(),
  ])
  return loadFaces()
}

const SIGNED = {
  change: leaving(async (face: MenuFace, pin?: string) =>
    (await changes()).changeSiteProfile()(face, pin),
  ),
  createHref: '/casas/nova',
  forgotHref: '/auth/pin',
}
const CASA = {
  change: leaving(
    async (face: MenuFace, pin?: string) =>
      (await changes()).changeCasaProfile(face, pin),
    { later: true },
  ),
  pickerHref: '/perfis',
  groupHref: '/perfis?grupo=sim',
}

export function SiteProfileMenu({
  owner: { person, name, avatar, casa, group },
}: {
  owner: {
    person: string
    name: string
    avatar?: string | undefined
    casa?: string | undefined
    group?: readonly MenuFace[] | undefined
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
      viewers={group ?? [face]}
      households={[]}
      load={load}
      {...(casa ? CASA : SIGNED)}
    />
  )
}
