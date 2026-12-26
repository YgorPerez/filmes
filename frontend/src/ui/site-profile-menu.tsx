import { personColors } from '@filmes/engine/person-colors'
import { changeCasaProfile, changeSiteProfile } from '#/content/profile-change'
import { loadFaces } from '#/content/profile-faces'
import { ProfileMenu } from './ds/profile-menu'
import {
  facesKey,
  type MenuFace,
  type ProfileMenuProps,
} from './ds/profile-menu-props'
import { leaving } from './profile-follow'

// Her face at the end of the bar, signed in with a Conta (#3678): the profiles of all her Casas, one tap away. On a
// Casa's browser (#3679), those of that Casa, and what its own page offers; a group is there with all its faces (#3671).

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

type Watcher = {
  person: string
  name: string
  avatar?: string | undefined
  casa?: string | undefined
  group?: readonly MenuFace[] | undefined
}

/** What the menu keeps the faces as, for Você to read them with its page. */
export const facesQuery = { queryKey: facesKey(), queryFn: loadFaces }

/** Who watches: her, or the whole group. */
export function viewersOf({
  person,
  name,
  avatar,
  group,
}: Watcher): readonly MenuFace[] {
  if (group) return group
  const face = {
    person,
    name,
    avatar: {
      initial: name.slice(0, 1).toUpperCase(),
      color: personColors([person]).get(person) ?? 1,
      ...(avatar && { id: avatar }),
    },
  }
  return [face]
}

/** Her menu, for the bar and for a phone's Você (#3685). */
export const siteMenu = (owner: Watcher): ProfileMenuProps => ({
  viewers: viewersOf(owner),
  households: [],
  load: loadFaces,
  ...(owner.casa ? CASA : SIGNED),
})

export function SiteProfileMenu({ owner }: { owner: Watcher }) {
  return <ProfileMenu {...siteMenu(owner)} />
}
